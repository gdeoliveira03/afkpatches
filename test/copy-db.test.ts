import assert from "node:assert/strict";
import { test } from "node:test";
import { copyDb } from "../src/copy-db.ts";
import { openDb, saveGame, savePosts } from "../src/db.ts";
import { getUnreadPosts, savePostRead } from "../src/post-reads.ts";

test("a copy keeps sorted posts sorted, and copying again picks up edits", async () => {
  const [from, to] = [await openDb("memory://"), await openDb("memory://")];
  const post = (gid: string, contents: string) => ({
    gid, appid: 7, title: `Post "${gid}" ✓`, url: "https://example.test", contents,
    postedAt: new Date("2026-01-02T03:04:05Z"), steamPatchTag: true,
  });
  const all = () => Promise.all([from, to].map((db) => db.query(
    `SELECT p.*, p.changed_at::text, r.changes, r.post_changed_at::text
     FROM posts p LEFT JOIN post_reads r USING (gid) ORDER BY gid`)));
  try {
    await saveGame(from, { appid: 7, name: "Test Game" });
    await savePosts(from, [post("1", "one"), post("2", "two")]);
    for (const unread of await getUnreadPosts(from, "2000-01-01")) {
      await savePostRead(from, unread, {
        isPatch: true, reason: "r", dropped: [], changes: [{ size: "major", summary: "Boats", quote: "q" }],
      });
    }
    assert.deepEqual(await copyDb(from, to), { games: 1, posts: 2, post_reads: 2 });
    assert.deepEqual(await getUnreadPosts(to, "2000-01-01"), []);

    await savePosts(from, [post("1", "edited")]);
    await copyDb(from, to);
    const [before, after] = await all();
    assert.deepEqual(after, before);
    assert.equal((await getUnreadPosts(to, "2000-01-01")).length, 1);

    // The other database updates itself, so an older copy mustn't undo that.
    await savePosts(to, [post("2", "edited there")]);
    await copyDb(from, to);
    const [kept] = await to.query<{ contents: string }>("SELECT contents FROM posts WHERE gid = '2'");
    assert.equal(kept?.contents, "edited there");
  } finally {
    await from.close();
    await to.close();
  }
});
