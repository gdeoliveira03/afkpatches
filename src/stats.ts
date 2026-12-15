// npm run stats: what's in the database, per game.

import { openDb } from "./db.ts";

const db = await openDb();
try {
  const rows = await db.query(
    `SELECT g.name AS game,
       count(*)::int AS posts,
       count(*) FILTER (WHERE p.steam_patch_tag)::int AS steam_tagged,
       to_char(min(p.posted_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS oldest,
       to_char(max(p.posted_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS newest,
       (sum(length(p.contents)) / 4)::int AS rough_tokens
     FROM posts p JOIN games g USING (appid)
     GROUP BY g.appid, g.name
     ORDER BY posts DESC`,
  );
  console.table(rows);
} finally {
  await db.close();
}
