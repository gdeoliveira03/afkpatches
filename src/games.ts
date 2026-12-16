// The games people can pick, and their page addresses.

import type { Db, Game } from "./db.ts";

export type ListedGame = Game & { slug: string; lastUpdate: Date | null };

/** Every game by name, with the date of its newest patch. */
export async function listGames(db: Db): Promise<ListedGame[]> {
  const games = await db.query<Game & { lastUpdate: Date | null }>(
    `SELECT g.appid, g.name, max(p.posted_at) FILTER (WHERE r.is_patch) AS "lastUpdate"
     FROM games g LEFT JOIN posts p USING (appid) LEFT JOIN post_reads r USING (gid)
     GROUP BY g.appid, g.name
     ORDER BY g.name`,
  );
  return games.map((game) => ({ ...game, slug: slugOf(game.name) }));
}

/** "Baldur's Gate 3" becomes "baldurs-gate-3". */
export const slugOf = (name: string) =>
  name.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\d]+/gu, "-").replace(/^-|-$/g, "");
