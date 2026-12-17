// Stores what the classifier said, so each post is paid for once and reused for everyone.

import { PROMPT_VERSION, type PostRead, type PostToRead } from "./classifier.ts";
import { MODEL } from "./claude.ts";
import type { Db } from "./db.ts";

export type UnreadPost = PostToRead & { changedAt: string };

/** Posts since a date that are new, edited, or were read with an older prompt. Newest first. */
export function getUnreadPosts(db: Db, since: string): Promise<UnreadPost[]> {
  return db.query<UnreadPost>(
    `SELECT p.gid, g.name AS game, p.title, p.contents, p.changed_at::text AS "changedAt"
     FROM posts p JOIN games g USING (appid) LEFT JOIN post_reads r USING (gid)
     WHERE p.posted_at >= $1::date
       AND (r.gid IS NULL OR r.post_changed_at <> p.changed_at OR r.prompt_version <> $2)
     ORDER BY p.posted_at DESC`,
    [since, PROMPT_VERSION],
  );
}

export async function savePostRead(db: Db, post: UnreadPost, read: PostRead): Promise<void> {
  await db.query(
    `INSERT INTO post_reads (gid, is_patch, reason, changes, model, prompt_version, post_changed_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::timestamptz)
     ON CONFLICT (gid) DO UPDATE SET
       is_patch = excluded.is_patch, reason = excluded.reason, changes = excluded.changes,
       model = excluded.model, prompt_version = excluded.prompt_version,
       post_changed_at = excluded.post_changed_at, read_at = now()`,
    [post.gid, read.isPatch, read.reason, JSON.stringify(read.changes), MODEL, PROMPT_VERSION, post.changedAt],
  );
}
