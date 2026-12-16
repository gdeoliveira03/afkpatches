import { cache } from "react";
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

/** Asked once per page view, however many parts of the page need it. */
export const getGames = cache(async () => listGames(await getDb()));
