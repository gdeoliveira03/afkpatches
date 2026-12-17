import assert from "node:assert/strict";
import { test } from "node:test";
import { DAILY_QUESTIONS, MONTHLY_DOLLARS, MOST_PER_QUESTION, startQuestion, visitorId } from "../src/allowance.ts";
import { openDb, type Db } from "../src/db.ts";

async function withDb(run: (db: Db) => Promise<void>) {
  const db = await openDb("memory://");
  try {
    await run(db);
  } finally {
    await db.close();
  }
}

/** Asks and finishes one question. Returns how many the visitor has left, or why it was refused. */
async function askOne(db: Db, visitor: string, cost: number, now?: Date) {
  const allowance = await startQuestion(db, visitor, now);
  if (allowance.refused) return allowance.refused;
  await allowance.finish(cost);
  return allowance.left;
}

const spent = async (db: Db) =>
  (await db.query<{ month: string; dollars: number }>("SELECT month, dollars::float AS dollars FROM spending ORDER BY month"));

test("each visitor gets so many questions a day", () => withDb(async (db) => {
  const today = new Date("2026-12-31T23:59:00Z");
  const asked = await Promise.all(Array.from({ length: DAILY_QUESTIONS + 3 }, () => askOne(db, "a", 0.002, today)));
  assert.equal(asked.filter((result) => result === "visitor").length, 3);
  assert.equal(await askOne(db, "b", 0.002, today), DAILY_QUESTIONS - 1);

  assert.equal(await askOne(db, "a", 0.002, new Date("2027-01-01T00:01:00Z")), DAILY_QUESTIONS - 1);
  // Yesterday's visitors are forgotten, and the new month starts from zero.
  assert.equal((await db.query("SELECT FROM visitor_questions")).length, 1);
  const months = await spent(db);
  assert.deepEqual(months.map(({ month, dollars }) => [month, dollars.toFixed(3)]), [["2026-12", "0.022"], ["2027-01", "0.002"]]);
}));

test("questions asked at the same time can't pass the monthly limit together", () => withDb(async (db) => {
  const all = await Promise.all(Array.from({ length: 100 }, (_, i) => startQuestion(db, `visitor ${i}`)));
  const running = all.flatMap((allowance) => (allowance.refused ? [] : [allowance]));
  assert.equal(running.length, Math.floor(MONTHLY_DOLLARS / MOST_PER_QUESTION));
  assert.ok(all.filter((allowance) => allowance.refused).every((allowance) => allowance.refused === "month"));

  // Once their real cost is known, there's room again.
  for (const { finish } of running) await finish(0.002);
  assert.equal(await askOne(db, "late", 0.002), DAILY_QUESTIONS - 1);
}));

test("a question that failed before it cost anything isn't counted", () => withDb(async (db) => {
  for (let i = 0; i < DAILY_QUESTIONS * 2; i++) assert.equal(await askOne(db, "a", 0), DAILY_QUESTIONS - 1);
  assert.equal((await spent(db))[0]!.dollars, 0);
}));

test("a visitor is the same all day and hard to trace", () => {
  const day = new Date("2026-12-17T10:00:00Z");
  const id = (ip: string, now = day, secret = "s") => visitorId(ip, secret, now);
  assert.equal(id("203.0.113.7"), id("203.0.113.7", new Date("2026-12-17T23:00:00Z")));
  assert.equal(id("203.0.113.7"), id("::ffff:203.0.113.7"));
  assert.equal(id("2001:db8:1:2::9"), id("2001:0DB8:1:2:aaaa:bbbb:cccc:dddd"));
  const different = [id("203.0.113.7"), id("203.0.113.8"), id("2001:db8:1:2::9"), id("2001:db8:1:3::9"), id("2001:db8::9"), id("::1"),
    id("203.0.113.7", new Date("2026-12-18T10:00:00Z")), id("203.0.113.7", day, "other")];
  assert.equal(new Set(different).size, different.length);
  assert.doesNotMatch(id("203.0.113.7"), /203/);
});
