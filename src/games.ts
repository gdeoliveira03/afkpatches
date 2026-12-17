// The games people can pick, and their page addresses.

import type { Db, Game } from "./db.ts";

export type ListedGame = Game & { slug: string; lastUpdate: Date | null };

/** Every game by name, with the date of its newest patch. */
export async function listGames(db: Db): Promise<ListedGame[]> {
  const games = await db.query<Game & { lastUpdate: Date | null }>(
    `SELECT g.appid, g.name, max(p.posted_at) FILTER (WHERE r.is_patch) AS "lastUpdate"
     FROM games g LEFT JOIN posts p USING (appid) LEFT JOIN post_reads r USING (gid)
     GROUP BY g.appid, g.name
     ORDER BY lower(g.name)`,
  );
  return games.map((game) => ({ ...game, slug: slugOf(game.name) }));
}

/** For commands: the one game whose name contains these words, or that has this Steam app ID. */
export async function findGame(db: Db, wanted: string): Promise<Game> {
  const games = await db.query<Game>("SELECT appid, name FROM games ORDER BY name");
  const words = wanted.toLowerCase();
  // A full name wins, so "Path of Exile" doesn't also mean "Path of Exile 2".
  const exact = games.filter(({ appid, name }) => String(appid) === words || name.toLowerCase() === words);
  const matches = exact.length > 0 ? exact : games.filter(({ name }) => name.toLowerCase().includes(words));
  if (matches.length !== 1) {
    const found = matches.length > 0 ? matches : games;
    throw new RangeError(`Pick one game: ${found.map((game) => game.name).join(", ")}`);
  }
  return matches[0]!;
}

/** "Baldur's Gate 3" becomes "baldurs-gate-3". */
export const slugOf = (name: string) =>
  name.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\d]+/gu, "-").replace(/^-|-$/g, "");
