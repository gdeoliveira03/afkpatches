// Says whether a game still posts patch notes on Steam. Some publishers (Overwatch, for
// example) only post announcements there and keep the details on their own site, and the
// app has to be upfront about that.
//
// A post counts as patch notes if Steam tagged it, or if it uses change words like "fixed" or
// "reduced" at least 4 times. Titles aren't used: Rust never says "patch" in its titles, and
// Path of Exile puts version numbers in release-date news. If the classifier has read the post,
// it has to agree. Its answer isn't enough alone, because it also counts announcements of new
// heroes or maps, and Overwatch posts those without its balance changes.

import type { Db } from "./db.ts";

export const MIN_CHANGE_WORDS = 4;
export const CHANGE_WORDS =
  "\\m(fixed|fixes|reduced|increased|decreased|lowered|adjusted|buffed|nerfed|no longer|now (deals?|has|have|grants?))\\M";

export type Coverage = {
  appid: number;
  name: string;
  level: "patch notes" | "announcements only";
  lastPatchNotes: Date | null;
};

/** Every game, or just one when given its app ID. */
export async function getCoverage(db: Db, now = new Date(), appid: number | null = null): Promise<Coverage[]> {
  const rows = await db.query<{ appid: number; name: string; last_patch_notes: Date | null }>(
    `SELECT g.appid, g.name, max(p.posted_at) FILTER (
       WHERE coalesce(r.is_patch, true) AND (p.steam_patch_tag
         OR (SELECT count(*) FROM regexp_matches(p.contents, $1, 'gi')) >= $2)
     ) AS last_patch_notes
     FROM games g LEFT JOIN posts p USING (appid) LEFT JOIN post_reads r USING (gid)
     WHERE $3::integer IS NULL OR g.appid = $3
     GROUP BY g.appid, g.name
     ORDER BY g.name`,
    [CHANGE_WORDS, MIN_CHANGE_WORDS, appid],
  );

  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
  return rows.map((row) => ({
    appid: row.appid,
    name: row.name,
    level: row.last_patch_notes && row.last_patch_notes >= yearAgo ? "patch notes" : "announcements only",
    lastPatchNotes: row.last_patch_notes,
  }));
}
