import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDb, saveGame, savePosts } from "../src/db.ts";
import type { Post } from "../src/steam.ts";

const post = (gid: string, contents = "text"): Post => ({
  gid, appid: 7, title: `Post "${gid}" ✓`, url: "https://example.test", contents,
  postedAt: new Date("2026-01-02T03:04:05Z"), steamPatchTag: false,
});

test("a rerun adds only new posts and updates only edited ones", async () => {
  const db = await openDb("memory://");
  try {
    await saveGame(db, { appid: 7, name: "Test Game" });
    assert.deepEqual(await savePosts(db, [post("1"), post("2")]), { added: 2, edited: 0 });
    assert.deepEqual(await savePosts(db, [post("1"), post("2")]), { added: 0, edited: 0 });
    assert.deepEqual(await savePosts(db, [post("1", "fixed"), post("2"), post("3")]), { added: 1, edited: 1 });

    const rows = await db.query<{ title: string; contents: string; posted_at: Date }>(
      "SELECT title, contents, posted_at FROM posts WHERE gid = $1", ["1"]);
    assert.equal(rows[0]?.contents, "fixed");
    assert.equal(rows[0]?.title, 'Post "1" ✓');
    assert.equal(rows[0]?.posted_at.toISOString(), "2026-01-02T03:04:05.000Z");
  } finally {
    await db.close();
  }
});

test("a second process can't open the local database, but a leftover lock doesn't block it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "afkpatches-"));
  const path = join(folder, "db");
  try {
    const db = await openDb(path);
    await assert.rejects(openDb(path), /in use by process/);
    await db.close();

    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    await writeFile(`${path}.lock`, String(gone));
    await (await openDb(path)).close();
    assert.deepEqual(await readdir(folder), ["db"]);
  } finally {
    await rm(folder, { recursive: true });
  }
});
