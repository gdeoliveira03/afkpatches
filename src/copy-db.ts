// Copies everything from one database to another, so posts that were already sorted don't have
// to be paid for again. Running it again updates what changed. It never deletes anything, and never
// replaces a post or an answer with an older one, because the other database may update itself.

import type { Db } from "./db.ts";

// In this order, because posts point to games and reads point to posts.
const TABLES = [
  { table: "games", key: "appid" },
  { table: "posts", key: "gid", changed: "changed_at" },
  { table: "post_reads", key: "gid", changed: "read_at" },
];
const BATCH_SIZE = 200;

export async function copyDb(from: Db, to: Db): Promise<Record<string, number>> {
  const copied: Record<string, number> = {};
  for (const { table, key, changed } of TABLES) {
    // As JSON, dates keep their microseconds. A JavaScript Date would round them.
    const rows = await from.query<{ row: object }>(`SELECT to_jsonb(t) AS row FROM ${table} t`);
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE).map(({ row }) => row);
      const updates = Object.keys(batch[0]!).map((column) => `${column} = excluded.${column}`);
      await to.query(
        `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)
         ON CONFLICT (${key}) DO UPDATE SET ${updates.join(", ")}
         ${changed ? `WHERE excluded.${changed} > ${table}.${changed}` : ""}`,
        [JSON.stringify(batch)],
      );
    }
    copied[table] = rows.length;
  }
  return copied;
}
