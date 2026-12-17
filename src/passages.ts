// Searching patches. Each one is cut into passages of a few lines, so a search finds the part
// that matters instead of a whole post with thousands of words. No AI calls.

import { bbcodeToText } from "./bbcode.ts";
import type { Source } from "./brief.ts";
import type { Db } from "./db.ts";

const FULL_LENGTH = 700;
const MIN_LENGTH = 300;

export type SourceWithId = Source & { gid: string };
export type Passage = SourceWithId & { position: number; contents: string };

/** Cuts text between lines, at a heading when it can. A heading is repeated if its part continues. */
export function splitPassages(text: string): string[] {
  const passages: string[] = [];
  let lines: string[] = [];
  let heading = "";
  const length = () => lines.reduce((sum, line) => sum + line.length + 1, 0);
  for (const line of text.split("\n")) {
    const startsPart = isHeading(line);
    if (lines.length > 0 && (length() + line.length > FULL_LENGTH || (startsPart && length() >= MIN_LENGTH))) {
      passages.push(lines.join("\n"));
      lines = heading && !startsPart ? [heading] : [];
    }
    if (startsPart) heading = line;
    lines.push(line);
  }
  passages.push(lines.join("\n"));
  return passages;
}

/** Short lines like "Shotguns" or "- Axe:" that name what the next lines are about. */
const isHeading = (line: string) => line.length <= 80 && (line.endsWith(":") || !/^[-•·*]|[.!?,;)]$/.test(line));

/** Cuts up patches that are new or were edited. Returns how many. */
export async function indexPatches(db: Db): Promise<number> {
  const posts = await db.query<{ gid: string; contents: string; changedAt: string }>(
    `SELECT p.gid, p.contents, p.changed_at::text AS "changedAt"
     FROM posts p JOIN post_reads r USING (gid)
     WHERE r.is_patch AND NOT EXISTS (
       SELECT FROM passages s WHERE s.gid = p.gid AND s.position = 0 AND s.post_changed_at = p.changed_at
     )`,
  );
  for (const { gid, contents, changedAt } of posts) {
    const passages = splitPassages(bbcodeToText(contents));
    // An edit can make a post shorter. The old pieces go first, so a run that stops here tries again.
    await db.query("DELETE FROM passages WHERE gid = $1 AND position >= $2", [gid, passages.length]);
    await db.query(
      `INSERT INTO passages (gid, position, contents, post_changed_at)
       SELECT $1, n - 1, contents, $3::timestamptz
       FROM jsonb_array_elements_text($2::jsonb) WITH ORDINALITY AS t (contents, n)
       ON CONFLICT (gid, position) DO UPDATE SET
         contents = excluded.contents, post_changed_at = excluded.post_changed_at`,
      [gid, JSON.stringify(passages), changedAt],
    );
  }
  return posts.length;
}

type SearchOptions = { since?: string | null; until?: string | null; limit?: number };

/**
 * Best matches first. Passages with every word beat ones with only some, and the patch's title
 * counts a little. The biggest game has about 3,000 passages and takes half a
 * second, so this doesn't need an index yet. The README says why it doesn't use embeddings.
 */
export function searchPassages(db: Db, appid: number, query: string, { since, until, limit = 8 }: SearchOptions = {}): Promise<Passage[]> {
  return db.query<Passage>(
    `WITH wanted AS (
       SELECT plainto_tsquery('english', $2) AS all_words,
              replace(plainto_tsquery('english', $2)::text, ' & ', ' | ')::tsquery AS any_word
     ), found AS (
       SELECT p.gid, p.title, p.url, p.posted_at AS "postedAt", s.position, s.contents,
              setweight(to_tsvector('english', s.contents), 'A') || setweight(to_tsvector('english', p.title), 'C') AS words
       FROM passages s JOIN posts p USING (gid) JOIN post_reads r USING (gid)
       WHERE p.appid = $1 AND r.is_patch
         AND ($3::date IS NULL OR p.posted_at >= $3::date)
         AND ($4::date IS NULL OR p.posted_at < $4::date + 1)
     )
     SELECT gid, title, url, "postedAt", position, contents
     FROM found, wanted
     WHERE words @@ any_word
     ORDER BY words @@ all_words DESC, ts_rank(words, any_word, 1) DESC, "postedAt" DESC, position
     LIMIT $5`,
    [appid, query, since ?? null, until ?? null, limit],
  );
}
