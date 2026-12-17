import { cache } from "react";
import { getBrief } from "../src/brief.ts";
import { openDb, type Db } from "../src/db.ts";
import { listGames } from "../src/games.ts";

// Kept on globalThis because `next dev` reloads this file, and the local database can only be
// open once.
const shared = globalThis as { afkpatchesDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  shared.afkpatchesDb ??= openDb().catch((error: unknown) => {
    shared.afkpatchesDb = undefined;
    throw error;
  });
  return shared.afkpatchesDb;
}

// `cache` means each of these is asked once per page view, however many parts of the page need it.

export const getGames = cache(async () => listGames(await getDb()));

/** Null if the date isn't a real one in the past. */
export const getGameBrief = cache(async (appid: number, since: string) => {
  try {
    return await getBrief(await getDb(), appid, since);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
});
