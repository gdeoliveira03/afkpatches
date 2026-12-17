import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb, saveGame, savePosts, type Db } from "../src/db.ts";
import { indexPatches, searchPassages, splitPassages } from "../src/passages.ts";
import { getUnreadPosts, savePostRead } from "../src/post-reads.ts";

const post = (gid: string, contents: string, { appid = 7, postedAt = "2026-03-01T12:00:00Z" } = {}) =>
  ({ gid, appid, title: `Post ${gid}`, url: `https://example.test/${gid}`, contents, postedAt: new Date(postedAt), steamPatchTag: true });

async function withPosts(posts: ReturnType<typeof post>[], check: (db: Db) => Promise<void>) {
  const db = await openDb("memory://");
  try {
    await saveGame(db, { appid: 7, name: "Test Game" });
    await saveGame(db, { appid: 8, name: "Other Game" });
    await savePosts(db, posts);
    for (const unread of await getUnreadPosts(db, "2000-01-01")) {
      await savePostRead(db, unread, { isPatch: !unread.gid.startsWith("news"), reason: "r", changes: [], dropped: [] });
    }
    await check(db);
  } finally {
    await db.close();
  }
}

const found = async (db: Db, query: string, options = {}) =>
  (await searchPassages(db, 7, query, options)).map((passage) => passage.gid);

test("long notes are cut at headings, and a part that continues repeats its heading", () => {
  const bullets = (word: string, count: number) =>
    Array.from({ length: count }, (_, i) => `- ${word} change number ${i} with some detail`);
  const passages = splitPassages(["Shotguns", ...bullets("shotgun", 10), "Rifles", ...bullets("rifle", 25)].join("\n"));
  assert.ok(passages.length >= 3);
  assert.ok(passages.every((passage) => passage.length <= 760));
  assert.deepEqual(passages.map((passage) => passage.split("\n")[0]), ["Shotguns", ...passages.slice(1).map(() => "Rifles")]);
  assert.equal(passages.join("\n").match(/change number/g)?.length, 35);
  assert.deepEqual(splitPassages("One line."), ["One line."]);
});

test("search finds this game's patches, with every word first, then newest", () =>
  withPosts([
    post("old", "Bow damage reduced", { postedAt: "2025-01-01" }),
    post("new", "Bow damage reduced", { postedAt: "2026-01-01" }),
    post("some", "Arrow damage raised"),
    post("news1", "Bow damage contest"),
    post("other", "Bow damage reduced", { appid: 8 }),
  ], async (db) => {
    assert.equal(await indexPatches(db), 4);
    assert.deepEqual(await found(db, "was the bow's damage reduced?"), ["new", "old", "some"]);
    assert.deepEqual(await found(db, "bow", { since: "2026-01-01" }), ["new"]);
    assert.deepEqual(await found(db, "bow", { until: "2025-01-01" }), ["old"]);
    for (const nothing of ["helicopter", "the", "", "' & | ! ( :*"]) assert.deepEqual(await found(db, nothing), []);
  }));

test("an edited patch is cut up again, without leftovers", () =>
  withPosts([post("1", `${"Sword change here.\n".repeat(90)}Last line about shields`)], async (db) => {
    assert.equal(await indexPatches(db), 1);
    assert.equal(await indexPatches(db), 0);
    assert.deepEqual(await found(db, "shields"), ["1"]);
    await savePosts(db, [post("1", "Only boats now")]);
    assert.equal(await indexPatches(db), 1);
    assert.deepEqual([await found(db, "shields"), await found(db, "boats")], [[], ["1"]]);
  }));
