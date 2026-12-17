import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { openDb } from "../src/db.ts";
import { searchPassages } from "../src/passages.ts";
import { updateGames } from "../src/updater.ts";

const DAY = 24 * 60 * 60 * 1000;
const games = [{ appid: 7, name: "Boats" }, { appid: 8, name: "Trains" }];

type Item = { gid: string; contents: string; daysAgo: number };

/** A fake Steam and a fake Claude. Claude calls every post a patch, or fails with `claudeStatus`. */
async function setUp() {
  const db = await openDb("memory://");
  const now = Date.now();
  const steam = { 7: [] as Item[], 8: [] as Item[], down: new Set<string>(), claudeStatus: 200, claudeCalls: 0 };
  const client = new Anthropic({
    apiKey: "fake", maxRetries: 0,
    fetch: async () => {
      steam.claudeCalls++;
      if (steam.claudeStatus !== 200) return Response.json({ type: "error", error: { type: "x", message: "no" } }, { status: steam.claudeStatus });
      return Response.json({
        id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: JSON.stringify({ reason: "r", is_patch: true, changes: [] }) }],
        usage: { input_tokens: 10_000, output_tokens: 0 }, // $0.001
      });
    },
  });
  const fetch = (async (input: string | URL | Request) => {
    const params = new URL(String(input)).searchParams;
    const appid = params.get("appid")!;
    if (steam.down.has(appid)) return new Response("", { status: 403 });
    const all = steam[appid as "7" | "8"];
    const newsitems = all.map(({ gid, contents, daysAgo }) => ({
      gid, contents, title: `Post ${gid}`, url: `https://example.test/${gid}`, date: Math.floor((now - daysAgo * DAY) / 1000),
    }));
    return Response.json({ appnews: { newsitems, count: all.length } });
  }) as typeof globalThis.fetch;
  const update = (maxCost = 1) => updateGames(db, client, games, { maxCost, log: () => {}, steam: { fetch, delayMs: 0, retryMs: 0 } });
  const stored = async () => (await db.query<{ gid: string }>("SELECT gid FROM posts ORDER BY gid")).map(({ gid }) => gid);
  return { db, steam, update, stored };
}

test("gets new and edited posts, sorts only those, and makes them searchable", async () => {
  const { db, steam, update, stored } = await setUp();
  try {
    steam[7] = [{ gid: "b", contents: "Oars are faster", daysAgo: 5 }, { gid: "a", contents: "Sails added", daysAgo: 900 }];
    assert.deepEqual(await update(), []);
    assert.deepEqual(await stored(), ["a", "b"]);
    assert.equal(steam.claudeCalls, 2);

    assert.deepEqual(await update(), []);
    assert.equal(steam.claudeCalls, 2);

    steam[7] = [{ gid: "c", contents: "Anchors added", daysAgo: 0 }, { gid: "b", contents: "Oars are slower", daysAgo: 5 }, steam[7][1]!];
    assert.deepEqual(await update(), []);
    assert.equal(steam.claudeCalls, 4);
    const found = async (words: string) => (await searchPassages(db, 7, words)).map(({ contents }) => contents);
    assert.deepEqual([await found("anchors"), await found("oars")], [["Anchors added"], ["Oars are slower"]]);
  } finally {
    await db.close();
  }
});

test("one game failing doesn't stop the others, and the next update catches up", async () => {
  const { db, steam, update, stored } = await setUp();
  try {
    steam[7] = [{ gid: "a", contents: "x", daysAgo: 1 }];
    steam[8] = [{ gid: "b", contents: "y", daysAgo: 1 }];
    steam.down.add("7");
    const problems = await update();
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /^Boats: .*HTTP 403/);
    assert.deepEqual(await stored(), ["b"]);

    steam.down.clear();
    assert.deepEqual(await update(), []);
    assert.deepEqual(await stored(), ["a", "b"]);
  } finally {
    await db.close();
  }
});

test("stops at the spending limit, says so, and finishes the rest next time", async () => {
  const { db, steam, update } = await setUp();
  try {
    steam[7] = Array.from({ length: 20 }, (_, i) => ({ gid: String(i), contents: "x", daysAgo: i }));
    const [problem] = await update(0.003);
    assert.match(problem!, /^\d+ posts weren't sorted because the \$0\.003 limit was reached$/);
    assert.ok(steam.claudeCalls < 10, `${steam.claudeCalls} calls`);
    assert.deepEqual(await update(), []);
    assert.equal(steam.claudeCalls, 20);
  } finally {
    await db.close();
  }
});

test("keeps the new posts when Claude is out, and sorts them next time", async () => {
  const { db, steam, update, stored } = await setUp();
  try {
    steam[7] = [{ gid: "a", contents: "x", daysAgo: 1 }];
    steam.claudeStatus = 529;
    assert.match((await update())[0]!, /^No answer: Boats: Post a/);

    steam.claudeStatus = 401;
    await assert.rejects(update(), Anthropic.AuthenticationError);
    assert.deepEqual(await stored(), ["a"]);

    steam.claudeStatus = 200;
    assert.deepEqual(await update(), []);
    assert.equal((await db.query("SELECT FROM post_reads")).length, 1);
  } finally {
    await db.close();
  }
});
