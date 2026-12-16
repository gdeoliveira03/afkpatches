import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb, saveGame, savePosts } from "../src/db.ts";
import { getUnreadPosts, savePostRead } from "../src/post-reads.ts";
import type { Post } from "../src/steam.ts";

test("reads each post once, until it's edited or the prompt changes", async () => {
  const db = await openDb("memory://");
  const post = (gid: string, contents: string, postedAt = "2026-01-01"): Post => ({
    gid, appid: 7, title: "t", url: "https://example.test", contents, postedAt: new Date(postedAt), steamPatchTag: false,
  });
  const unread = async () => (await getUnreadPosts(db, "2025-01-01")).map((row) => row.gid).sort();
  const changes = [{ summary: "Door fixed", size: "minor" as const, quote: "Fixed the door" }];
  try {
    await saveGame(db, { appid: 7, name: "Test Game" });
    await savePosts(db, [post("1", "a"), post("2", "b"), post("old", "c", "2020-01-01")]);
    assert.deepEqual(await unread(), ["1", "2"]);

    for (const row of await getUnreadPosts(db, "2025-01-01")) {
      await savePostRead(db, row, { isPatch: true, reason: "r", changes, dropped: [] });
    }
    assert.deepEqual(await unread(), []);
    const [stored] = await db.query<{ changes: unknown }>("SELECT changes FROM post_reads WHERE gid = '1'");
    assert.deepEqual(stored?.changes, changes);

    await savePosts(db, [post("1", "edited")]);
    assert.deepEqual(await unread(), ["1"]);
    await db.query("UPDATE post_reads SET prompt_version = 0 WHERE gid = '2'");
    assert.deepEqual(await unread(), ["1", "2"]);
  } finally {
    await db.close();
  }
});
