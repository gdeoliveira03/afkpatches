// What changed in a game since someone last played, from posts the classifier has already
// read. Making a brief calls no AI, so it costs nothing.

import type { Change } from "./classifier.ts";
import { getCoverage, type Coverage } from "./coverage.ts";
import type { Db } from "./db.ts";
import { findOutsideNotes } from "./outside-notes.ts";

const MAX_HIGHLIGHTS = 10;
const SIZES = ["major", "medium", "minor"] as const;
const DAY = 24 * 60 * 60 * 1000;

export type Source = { title: string; url: string; postedAt: Date };
export type Highlight = Change & { source: Source };
export type Patch = Source & { changes: Change[] };
export type OutsideNotes = Source & { notesUrl: string };

export type Brief = {
  since: string;
  coverage: Coverage;
  /** The biggest changes, biggest first. */
  highlights: Highlight[];
  /** Every patch since then with all its changes, newest first. */
  patches: Patch[];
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

  const posts = await db.query<Patch & { contents: string; isPatch: boolean | null }>(
    `SELECT p.title, p.url, p.posted_at AS "postedAt", p.contents, r.is_patch AS "isPatch", r.changes
     FROM posts p LEFT JOIN post_reads r USING (gid)
     WHERE p.appid = $1 AND p.posted_at >= $2::date
     ORDER BY p.posted_at DESC, p.gid`,
    [appid, since],
  );
  const patches = posts
    .filter((post) => post.isPatch)
    .map(({ title, url, postedAt, changes }): Patch => ({ title, url, postedAt, changes }));
  return {
    since,
    coverage,
    highlights: pickHighlights(patches),
    patches,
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
 * patch's biggest change, newest patch first, then each one's second biggest, and so on. That
 * way one huge patch can't fill the list.
 */
function pickHighlights(patches: Patch[]): Highlight[] {
  const ranked = SIZES.flatMap((size) => {
    const bySize = patches.map(({ changes, ...source }) =>
      changes.filter((change) => change.size === size).map((change) => ({ ...change, source })),
    );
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
 * Updates are often announced twice, as a preview and again at release. Two changes are the
 * same news if they come from different posts within a month and share most of their words.
 * The repeat only leaves the highlights; it stays in the full list.
 */
function isRepeat(a: Highlight, b: Highlight): boolean {
  if (a.source.url === b.source.url) return false;
  if (Math.abs(a.source.postedAt.getTime() - b.source.postedAt.getTime()) > 31 * DAY) return false;
  const [wordsA, wordsB] = [keyWords(a.summary), keyWords(b.summary)];
  const shared = [...wordsA].filter((word) => wordsB.has(word)).length;
  return shared >= 3 && shared / Math.min(wordsA.size, wordsB.size) >= 0.55;
}

const FILLER = new Set("the and for are was were with that this from into now new add adds added has have can its game players player".split(" "));

const keyWords = (text: string) =>
  new Set((text.toLowerCase().match(/[\p{L}\d][\p{L}\d.'-]*/gu) ?? []).map((word) => word.replace(/[.'-]+$/, ""))
    .filter((word) => (word.length > 2 || /\d/.test(word)) && !FILLER.has(word)));

function isPastDate(text: string): boolean {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text) && text.length === 10 && date.getTime() <= Date.now();
}
