import assert from "node:assert/strict";
import { test } from "node:test";
import { getCoverage } from "../src/coverage.ts";
import { openDb, saveGame, savePosts } from "../src/db.ts";
import { getUnreadPosts, savePostRead } from "../src/post-reads.ts";

test("labels each game by its latest real patch notes", async () => {
  const db = await openDb("memory://");
  const notes = "Fixed a crash. Damage reduced. Health increased. Bows no longer miss.";
  const games = [
    { appid: 1, name: "A: untagged notes", contents: notes, date: "2026-11-01", tag: false },
    { appid: 2, name: "B: tagged, few words", contents: "Small update", date: "2026-11-01", tag: true },
    { appid: 3, name: "C: notes stopped", contents: notes, date: "2025-05-21", tag: true },
    { appid: 4, name: "D: only events", contents: "Double rewards! Fixed-time event.", date: "2026-11-01", tag: false },
  ];
  try {
    for (const g of games) {
      await saveGame(db, g);
      await savePosts(db, [{
        gid: String(g.appid), appid: g.appid, title: "3.29 Timeline", url: "https://example.test",
        contents: g.contents, postedAt: new Date(g.date), steamPatchTag: g.tag,
      }]);
    }
    await saveGame(db, { appid: 5, name: "E: no posts" });

    const coverage = await getCoverage(db, new Date("2026-12-12"));
    assert.deepEqual(
      coverage.map((c) => [c.name[0], c.level, c.lastPatchNotes?.toISOString().slice(0, 10) ?? null]),
      [
        ["A", "patch notes", "2026-11-01"],
        ["B", "patch notes", "2026-11-01"],
        ["C", "announcements only", "2025-05-21"],
        ["D", "announcements only", null],
        ["E", "announcements only", null],
      ],
    );

    // The classifier can rule a post out (B), but its yes isn't enough without notes-style text (D).
    for (const post of await getUnreadPosts(db, "2026-01-01")) {
      if (post.gid === "1") continue;
      await savePostRead(db, post, { isPatch: post.gid === "4", reason: "r", changes: [], dropped: [] });
    }
    assert.deepEqual(
      (await getCoverage(db, new Date("2026-12-12"))).map((c) => c.level),
      ["patch notes", "announcements only", "announcements only", "announcements only", "announcements only"],
    );
  } finally {
    await db.close();
  }
});
