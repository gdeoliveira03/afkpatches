// Brings the database up to date: gets new and edited posts from Steam, has Claude sort them, and
// makes the patches searchable. Safe to stop and rerun, because whatever is left gets done next time.

import type Anthropic from "@anthropic-ai/sdk";
import { readPosts } from "./classifier.ts";
import { saveGame, savePosts, type Db, type Game } from "./db.ts";
import { indexPatches } from "./passages.ts";
import { getUnreadPosts, savePostRead, type UnreadPost } from "./post-reads.ts";
import { fetchPosts, type PullOptions } from "./steam.ts";

/** Dollars per update. A normal day's posts cost well under a cent. */
export const USUAL_LIMIT = 0.05;
/** Publishers mostly edit recent posts, so each update looks at this many days again. */
const DAYS_TO_RECHECK = 30;

type UpdateOptions = {
  /** Stop sorting once this many dollars are spent. */
  maxCost: number;
  log?: (line: string) => void;
  steam?: PullOptions;
};

/**
 * Returns what went wrong, or an empty list. One bad game or post doesn't stop the rest, but a
 * Claude error that would fail every post, like a bad API key, is thrown.
 */
export async function updateGames(
  db: Db,
  client: Anthropic,
  games: Game[],
  { maxCost, log = console.log, steam }: UpdateOptions,
): Promise<string[]> {
  const problems: string[] = [];
  const newest = await db.query<{ appid: number; postedAt: Date }>(
    `SELECT appid, max(posted_at) AS "postedAt" FROM posts GROUP BY appid`,
  );
  for (const game of games) {
    try {
      const last = newest.find(({ appid }) => appid === game.appid)?.postedAt;
      // A game with no posts yet gets all of them.
      const recent = last && { since: new Date(last.getTime() - DAYS_TO_RECHECK * 24 * 60 * 60 * 1000), pageSize: 50 };
      const { posts } = await fetchPosts(game.appid, { ...recent, ...steam });
      await saveGame(db, game);
      const { added, edited } = await savePosts(db, posts);
      if (added + edited > 0) log(`${game.name}: ${added} new, ${edited} edited`);
    } catch (error) {
      problems.push(`${game.name}: ${error instanceof Error ? error.message : error}`);
    }
  }

  const unread = await getUnreadPosts(db, threeYearsAgo());
  const { saved, patches, cost, skipped } = await sortPosts(db, client, unread, {
    maxCost,
    onProblem: (problem) => problems.push(problem),
  });
  log(`Sorted ${saved} posts: ${patches} patches, ${saved - patches} not. Cost: $${cost.toFixed(4)}.`);
  if (skipped > 0) problems.push(`${skipped} posts weren't sorted because the $${maxCost} limit was reached`);
  return problems;
}

type SortOptions = { maxCost: number; onProblem: (problem: string) => void };

/** Has Claude sort posts into patches and news, and saves the answers. */
export async function sortPosts(
  db: Db,
  client: Anthropic,
  posts: UnreadPost[],
  { maxCost, onProblem }: SortOptions,
): Promise<{ saved: number; patches: number; cost: number; skipped: number }> {
  let saved = 0;
  let patches = 0;
  const { cost, skipped } = await readPosts(client, posts, {
    maxCost,
    onResult: async (post, result) => {
      if (!result.read) return onProblem(`No answer: ${post.game}: ${post.title} (${result.problem})`);
      await savePostRead(db, post, result.read);
      saved++;
      if (result.read.isPatch) patches++;
    },
  });
  await indexPatches(db);
  return { saved, patches, cost, skipped };
}

/** How far back posts get sorted. Older ones aren't worth paying for. */
export function threeYearsAgo(): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 3);
  return date.toISOString().slice(0, 10);
}
