import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDb, saveGame, savePosts } from "../src/db.ts";
import { pickPosts, readLabelSet, writeLabelSet } from "../src/label-set.ts";

test("picks an even, repeatable mix and saves it", async () => {
  const db = await openDb("memory://");
  const folder = await mkdtemp(join(tmpdir(), "afkpatches-"));
  try {
    // Game 1 has plenty of both kinds. Game 2 has no likely patches.
    for (const appid of [1, 2]) {
      await saveGame(db, { appid, name: `Game ${appid}` });
      await savePosts(db, Array.from({ length: 40 }, (_, i) => ({
        gid: `${appid}-${i}`, appid, title: "t", url: "https://example.test", contents: "text",
        postedAt: new Date(i < 30 ? "2026-01-01" : "2020-01-01"),
        steamPatchTag: appid === 1 && i % 2 === 0,
      })));
    }

    const set = await pickPosts(db, "2025-01-01", "2026-12-01", 21);
    const count = (game: string, guess: string) =>
      set.posts.filter((post) => post.game === game && post.keywordGuess === guess).length;
    assert.equal(new Set(set.posts.map((post) => post.gid)).size, 21);
    assert.deepEqual([count("Game 1", "patch"), count("Game 1", "not patch")], [7, 4]);
    assert.deepEqual([count("Game 2", "patch"), count("Game 2", "not patch")], [0, 10]);
    assert.ok(set.posts.every((post) => Number(post.gid.split("-")[1]) < 30), "only posts inside the dates");
    assert.deepEqual(await pickPosts(db, "2025-01-01", "2026-12-01", 21), set);
    await assert.rejects(pickPosts(db, "2025-01-01", "2026-12-01", 100), /Only found 60 of 100/);

    const file = join(folder, "labels.json");
    assert.equal(await readLabelSet(file), null);
    set.posts[0]!.label = "patch";
    await writeLabelSet(set, file);
    assert.deepEqual(await readLabelSet(file), set);
    assert.deepEqual(await readdir(folder), ["labels.json"]);
  } finally {
    await db.close();
    await rm(folder, { recursive: true });
  }
});
