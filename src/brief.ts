// What changed in a game since someone last played, from posts the classifier has already
// read. Making a brief calls no AI, so it costs nothing.

import type { Change } from "./classifier.ts";
import { getCoverage, type Coverage } from "./coverage.ts";
import type { Db } from "./db.ts";
import { findOutsideNotes } from "./outside-notes.ts";
import { isSameChange, keyWords, mergePosts, type Post, type Update } from "./same-update.ts";

const MAX_HIGHLIGHTS = 10;
const SIZES = ["major", "medium", "minor"] as const;
const DAY = 24 * 60 * 60 * 1000;

export type Source = { title: string; url: string; postedAt: Date };
export type Highlight = Change & { source: Source };
export type OutsideNotes = Source & { notesUrl: string };

export type Brief = {
  since: string;
  coverage: Coverage;
  /** The biggest changes, biggest first. */
  highlights: Highlight[];
  /** Every update since then with all its changes, newest first. */
  updates: Update[];
  /** Updates whose full notes are outside Steam, newest first. Their biggest changes may be missing. */
  outsideNotes: OutsideNotes[];
  /** Posts from this period the classifier hasn't read. Above 0 means changes may be missing. */
  unsorted: number;
};

/**
 * `since` is YYYY-MM-DD. Patches from that day are included, because the player may have
 * stopped before they came out. Returns null if the game isn't in the database.
 */
export async function getBrief(db: Db, appid: number, since: string): Promise<Brief | null> {
  if (!isPastDate(since)) throw new RangeError(`Not a past date in YYYY-MM-DD form: ${since}`);
  const [coverage] = await getCoverage(db, new Date(), appid);
  if (!coverage) return null;

  const posts = await db.query<Post & { contents: string; isPatch: boolean | null }>(
    `SELECT p.title, p.url, p.posted_at AS "postedAt", p.contents, p.steam_patch_tag AS "steamPatchTag",
            r.is_patch AS "isPatch", r.changes
     FROM posts p LEFT JOIN post_reads r USING (gid)
     WHERE p.appid = $1 AND p.posted_at >= $2::date
     ORDER BY p.posted_at DESC, p.gid`,
    [appid, since],
  );
  const updates = mergePosts(posts.filter((post) => post.isPatch));
  return {
    since,
    coverage,
    highlights: pickHighlights(updates),
    updates,
    outsideNotes: listOutsideNotes(posts),
    unsorted: posts.filter((post) => post.isPatch === null).length,
  };
}

/** Later posts often link the same notes again, so each link goes with the first post that had it. */
function listOutsideNotes(posts: (Source & { contents: string })[]): OutsideNotes[] {
  const byUrl = new Map<string, OutsideNotes>();
  for (const { title, url, postedAt, contents } of posts) {
    const notesUrl = findOutsideNotes(contents);
    if (notesUrl) byUrl.set(notesUrl, { title, url, postedAt, notesUrl });
  }
  return [...byUrl.values()].sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime());
}

/**
 * Major changes come before medium, and medium before minor. Within a size, it takes each
 * update's biggest change, newest update first, then each one's second biggest, and so on. That
 * way one huge update can't fill the list. In an update, the main post's changes come before
 * the ones only its other posts list.
 */
function pickHighlights(updates: Update[]): Highlight[] {
  const ranked = SIZES.flatMap((size) => {
    const bySize = updates.map((update) => [update, ...update.others].flatMap(({ changes, ...source }) =>
      changes.filter((change) => change.size === size).map((change) => ({ ...change, source })),
    ));
    const most = Math.max(0, ...bySize.map((changes) => changes.length));
    return Array.from({ length: most }, (_, rank) => bySize.flatMap((changes) => changes[rank] ?? [])).flat();
  });

  const picked: Highlight[] = [];
  for (const change of ranked) {
    if (picked.length === MAX_HIGHLIGHTS) break;
    if (!picked.some((other) => isRepeat(change, other))) picked.push(change);
  }
  return picked;
}

/**
 * Posts about the same update are already merged, but a repeat can slip through. Two changes are
 * the same news if they come from different posts within a month and share most of their words.
 * The repeat only leaves the highlights; it stays in the full list.
 */
function isRepeat(a: Highlight, b: Highlight): boolean {
  if (a.source.url === b.source.url) return false;
  if (Math.abs(a.source.postedAt.getTime() - b.source.postedAt.getTime()) > 31 * DAY) return false;
  return isSameChange(keyWords(a.summary), keyWords(b.summary));
}

function isPastDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text) && text.length === 10 && date.getTime() <= Date.now();
}
