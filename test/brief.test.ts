import assert from "node:assert/strict";
import { test } from "node:test";
import { getBrief } from "../src/brief.ts";
import type { Change } from "../src/classifier.ts";
import { openDb, saveGame, savePosts, type Db } from "../src/db.ts";
import { getUnreadPosts, savePostRead } from "../src/post-reads.ts";

type TestPost = { date: string; contents?: string; changes: [Change["size"], string][] | "news" | "unsorted" };

async function withPosts(posts: Record<string, TestPost>, check: (db: Db) => Promise<void>) {
  const db = await openDb("memory://");
  try {
    await saveGame(db, { appid: 7, name: "Test Game" });
    await saveGame(db, { appid: 8, name: "Other Game" });
    await savePosts(db, Object.entries(posts).map(([gid, { date, contents = "text" }]) => ({
      gid, appid: gid.startsWith("other") ? 8 : 7, title: `Post ${gid}`, url: `https://example.test/${gid}`,
      contents, postedAt: new Date(date), steamPatchTag: true,
    })));
    for (const post of await getUnreadPosts(db, "2000-01-01")) {
      const { changes } = posts[post.gid]!;
      if (changes === "unsorted") continue;
      const listed = changes === "news" ? [] : changes;
      await savePostRead(db, post, {
        isPatch: changes !== "news", reason: "r", dropped: [],
        changes: listed.map(([size, summary]) => ({ size, summary, quote: "q" })),
      });
    }
    await check(db);
  } finally {
    await db.close();
  }
}

test("a brief covers only this game's patches since the date, each with its source", () =>
  withPosts({
    before: { date: "2026-02-28T23:59:59Z", changes: [["major", "Too old"]] },
    sameDay: { date: "2026-03-01T00:00:00Z", changes: [["minor", "Door fixed"]] },
    later: { date: "2026-05-01", changes: [["major", "Boats added"]] },
    news: { date: "2026-05-02", changes: "news" },
    waiting: { date: "2026-05-03", changes: "unsorted" },
    other: { date: "2026-05-01", changes: [["major", "Wrong game"]] },
  }, async (db) => {
    const brief = (await getBrief(db, 7, "2026-03-01"))!;
    assert.equal(brief.coverage.name, "Test Game");
    assert.deepEqual(brief.updates.map((update) => update.title), ["Post later", "Post sameDay"]);
    assert.deepEqual(
      brief.highlights.map(({ summary, source }) => [summary, source.url]),
      [["Boats added", "https://example.test/later"], ["Door fixed", "https://example.test/sameDay"]],
    );
    assert.equal(brief.unsorted, 1);
  }));

test("highlights go by size, then spread across patches, and stop at 10", () =>
  withPosts({
    huge: { date: "2026-05-01", changes: Array.from({ length: 12 }, (_, i) => ["major", `Huge${i}`]) },
    small: { date: "2026-04-01", changes: [["medium", "Tweak"], ["major", "Small0"], ["major", "Small1"]] },
  }, async (db) => {
    const summaries = (await getBrief(db, 7, "2026-01-01"))!.highlights.map((change) => change.summary);
    assert.deepEqual(summaries, ["Huge0", "Small0", "Huge1", "Small1", "Huge2", "Huge3", "Huge4", "Huge5", "Huge6", "Huge7"]);
  }));

test("an update announced twice is highlighted once, but similar changes months apart both stay", () => {
  const hero = "New Tank hero D.Mon joins the roster";
  return withPosts({
    release: { date: "2026-05-10", changes: [["major", "A new Tank Hero, D.Mon, is added to the game."]] },
    preview: { date: "2026-05-01", changes: [["major", hero]] },
    months: { date: "2026-01-10", changes: [["major", hero]] },
  }, async (db) => {
    const brief = (await getBrief(db, 7, "2026-01-01"))!;
    assert.deepEqual(brief.highlights.map((change) => change.source.title), ["Post release", "Post months"]);
    assert.equal(brief.updates.length, 3);
  });
});

test("posts about one update are merged, and changes only a preview lists are highlighted last", () => {
  const shared: [Change["size"], string][] = ["Boats sail between distant islands", "Horses carry heavy cargo loads", "Castles burn during siege battles", "Merchants sell rare spices cheaply"]
    .map((summary) => ["medium", summary]);
  return withPosts({
    release: { date: "2026-05-10", changes: shared },
    preview: { date: "2026-05-01", changes: [["medium", "Dragons guard mountain treasure"], ...shared] },
  }, async (db) => {
    const { updates, highlights } = (await getBrief(db, 7, "2026-01-01"))!;
    assert.deepEqual(updates.map(({ title, others }) => [title, others.map((post) => [post.title, post.changes.length])]), [["Post release", [["Post preview", 1]]]]);
    assert.deepEqual(highlights.map((change) => change.source.title), [...shared.map(() => "Post release"), "Post preview"]);
  });
});

test("lists updates whose full notes are outside Steam, even when the post is only a link", () => {
  const link = (patch: string) => `Patch notes are [url=https://game.test/${patch}]here[/url]`;
  return withPosts({
    recap: { date: "2026-06-01", contents: link("1.1"), changes: "news" },
    onlyLink: { date: "2026-05-01", contents: link("1.2"), changes: "news" },
    original: { date: "2026-04-01", contents: link("1.1"), changes: [["minor", "Door fixed"]] },
  }, async (db) => {
    const { outsideNotes } = (await getBrief(db, 7, "2026-01-01"))!;
    assert.deepEqual(outsideNotes.map((notes) => [notes.title, notes.notesUrl]), [
      ["Post onlyLink", "https://game.test/1.2"],
      ["Post original", "https://game.test/1.1"],
    ]);
  });
});

test("refuses bad and future dates, and returns null for an unknown game", () =>
  withPosts({}, async (db) => {
    for (const date of ["2026-02-30", "03/01/2026", "2026-3-1", "", "2999-01-01"]) {
      await assert.rejects(getBrief(db, 7, date), RangeError, date);
    }
    assert.equal(await getBrief(db, 999, "2026-01-01"), null);
    assert.deepEqual((await getBrief(db, 7, "2026-01-01"))!.highlights, []);
  }));
