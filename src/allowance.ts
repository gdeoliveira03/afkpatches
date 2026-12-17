// Decides who may ask the agent a question on the site's own API key: so many a day for each
// visitor, and a hard limit on dollars a month for everyone together.

import { createHmac } from "node:crypto";
import type { Db } from "./db.ts";

export const DAILY_QUESTIONS = 10;
export const MONTHLY_DOLLARS = 10;
/**
 * More than one question can cost: 8 steps of 100,000 tokens with nothing reused, the longest
 * possible answers, and the check. Most cost about $0.002.
 */
export const MOST_PER_QUESTION = 0.12;

export type Allowance =
  | { refused: "visitor" | "month" }
  | {
      refused: null;
      /** Questions this visitor still has today. */
      left: number;
      /** Call this once the question is over, even if it failed, with what it cost in dollars. */
      finish(cost: number): Promise<void>;
    };

/**
 * Uses up one of the visitor's questions and sets aside the most it can cost, so many questions
 * at once can't pass the limit together. If `finish` is never called, all of that stays spent.
 */
export async function startQuestion(db: Db, visitor: string, now = new Date()): Promise<Allowance> {
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  await db.query("DELETE FROM visitor_questions WHERE day < $1::date", [day]);

  // In both of these, Postgres locks the row and checks the limit again before it adds to it.
  const [counted] = await db.query<{ asked: number }>(
    `INSERT INTO visitor_questions AS v (day, visitor, asked) VALUES ($1, $2, 1)
     ON CONFLICT (day, visitor) DO UPDATE SET asked = v.asked + 1 WHERE v.asked < $3
     RETURNING asked`,
    [day, visitor, DAILY_QUESTIONS],
  );
  if (!counted) return { refused: "visitor" };

  const [reserved] = await db.query(
    `INSERT INTO spending AS s (month, dollars) VALUES ($1, $2)
     ON CONFLICT (month) DO UPDATE SET dollars = s.dollars + $2 WHERE s.dollars + $2 <= $3
     RETURNING month`,
    [month, MOST_PER_QUESTION, MONTHLY_DOLLARS],
  );
  if (!reserved) return { refused: "month" };

  return {
    refused: null,
    left: DAILY_QUESTIONS - counted.asked,
    async finish(cost) {
      await db.query("UPDATE spending SET dollars = dollars + $2 WHERE month = $1", [month, cost - MOST_PER_QUESTION]);
      // It failed before anything was spent, so it doesn't count against the visitor.
      if (cost === 0) {
        await db.query("UPDATE visitor_questions SET asked = asked - 1 WHERE day = $1 AND visitor = $2", [day, visitor]);
      }
    },
  };
}

/**
 * A stand-in for an IP address that can't be turned back into one without `secret`, and is
 * different every day.
 */
export function visitorId(ip: string, secret: string, now = new Date()): string {
  return createHmac("sha256", secret).update(`${now.toISOString().slice(0, 10)} ${networkOf(ip)}`).digest("hex");
}

/** One home gets a whole block of IPv6 addresses, so only the first half of one counts. */
function networkOf(ip: string): string {
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, "");
  if (!address.includes(":")) return address;
  const [start = "", end] = address.toLowerCase().split("::");
  const groups = start.split(":").map((group) => group.replace(/^0+(?=.)/, ""));
  if (end !== undefined) groups.push(...Array<string>(8).fill("0"));
  return groups.slice(0, 4).join(":");
}
