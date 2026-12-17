// One update often gets several posts: a preview, a public test, the patch notes, a recap. This
// puts them together, so an update shows up once. It compares the changes the classifier
// found, so it calls no AI.

import type { Change } from "./classifier.ts";

const DAY = 24 * 60 * 60 * 1000;
/** Previews and public tests come up to a month before the release. */
const MAX_DAYS_APART = 31;
/** Hiding a change takes a closer match than grouping posts, so a real one doesn't get lost. */
const MIN_SHARE_TO_HIDE = 0.66;

export type Post = {
  title: string;
  url: string;
  postedAt: Date;
  changes: Change[];
  /** The publisher tagged it as patch notes on Steam. */
  steamPatchTag: boolean;
};
/** The post that covers the update best. `others` only have the changes no post before them lists. */
export type Update = Post & { others: Post[] };

type Compared = { post: Post; words: Set<string>[]; version: string | undefined };

/** `posts` are from one game, newest first. The updates come back in the same order. */
export function mergePosts(posts: Post[]): Update[] {
  const compared = posts.map((post): Compared => (
    { post, words: post.changes.map(({ summary }) => keyWords(summary)), version: versionIn(post.title) }
  ));
  const groups: Compared[][] = [];
  // Posts with a version go first, so a recap without one joins the update it fits best.
  for (const next of [...compared.filter(({ version }) => version), ...compared.filter(({ version }) => !version)]) {
    let best: Compared[] | undefined;
    let bestMatch = 0;
    for (const group of groups) {
      if (group.some((other) => daysApart(other.post, next.post) > MAX_DAYS_APART)) continue;
      const match = Math.max(...group.map((other) => matchUpdates(other, next)));
      if (match > bestMatch) [best, bestMatch] = [group, match];
    }
    if (best) best.push(next);
    else groups.push([next]);
  }
  return groups.map(toUpdate).sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime());
}

export const countChanges = ({ changes, others }: Update): number =>
  others.reduce((sum, post) => sum + post.changes.length, changes.length);

/**
 * How much of the shorter post is in the longer one, or 0 if they're about different updates.
 * Posts with the same version can share little, because previews are worded differently.
 * Different versions, or two posts tagged as patch notes, have to share most of their changes.
 * Small fixes are often worded alike, so a post with one or two has to match fully, in the same week.
 */
function matchUpdates(a: Compared, b: Compared): number {
  const [short, long] = a.words.length <= b.words.length ? [a, b] : [b, a];
  const sameVersion = a.version !== undefined && a.version === b.version;
  const left = [...long.words];
  let repeated = 0;
  for (const words of short.words) {
    const match = left.findIndex((other) => isSameChange(words, other, sameVersion ? 0.4 : undefined));
    if (match === -1) continue;
    left.splice(match, 1);
    repeated++;
  }
  const share = repeated / short.words.length;
  const separate = !sameVersion && ((a.version && b.version) || (a.post.steamPatchTag && b.post.steamPatchTag));
  const isMatch = sameVersion ? repeated >= 2 && share >= 0.3
    : separate ? repeated >= 4 && share >= 0.7
    : (repeated >= 3 && share >= 0.6) || (share === 1 && daysApart(a.post, b.post) <= 7);
  // The same version wins over a post that only shares more words.
  return isMatch ? share + (sameVersion ? 1 : 0) : 0;
}

function toUpdate(group: Compared[]): Update {
  group.sort((a, b) => b.post.postedAt.getTime() - a.post.postedAt.getTime());
  const main = mainPost(group);
  const listed = [...main.words];
  const others = group.filter((other) => other !== main).map(({ post, words }) => {
    const changes = post.changes.filter((_, i) => !listed.some((seen) => isSameChange(seen, words[i]!, MIN_SHARE_TO_HIDE)));
    listed.push(...words);
    return { ...post, changes };
  });
  return { ...main.post, others };
}

const BEFORE_RELEASE = /(\b(beta|ptb|exp|experimental|unstable|public test|pre-?release|preliminary|tentative|preview|upcoming|coming|arrives|drops)|_test)\b/i;

/**
 * The newest post that looks like the released update's patch notes. If none does, it's the
 * newest one after the release, or else the newest. Short posts like recaps don't count.
 */
function mainPost(group: Compared[]): Compared {
  const most = Math.max(...group.map(({ post }) => post.changes.length));
  const full = group.filter(({ post }) => post.changes.length >= most * 0.6);
  const released = full.filter(({ post }) => !BEFORE_RELEASE.test(post.title));
  return released.find(({ post }) => post.steamPatchTag || /patch notes/i.test(post.title))
    ?? released.find(({ version }) => version) ?? released[0] ?? full[0]!;
}

/** True if two summaries share most of their words. Pass the key words of each. */
export function isSameChange(a: Set<string>, b: Set<string>, minShare = 0.55): boolean {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= minShare;
}

const FILLER = new Set("the and for are was were with that this from into now new add adds added has have can its game players player".split(" "));

export const keyWords = (text: string) =>
  new Set((text.toLowerCase().match(/[\p{L}\d][\p{L}\d.'-]*/gu) ?? []).map((word) => word.replace(/[.'-]+$/, ""))
    .filter((word) => (word.length > 2 || /\d/.test(word)) && !FILLER.has(word))
    .map((word) => word.replace(/(?<=\p{L}{3})(ing|ed|es|s|e)$/u, "")));

/** The version or date in a title, like 1.4.1 or 4/17/26. "1.1 Hot Fix 8" isn't the same as "1.1". */
function versionIn(title: string): string | undefined {
  // "1.2 Update Fixes v1.2.3.1" has two, and the longest says the most.
  const [version] = [...title.matchAll(/\d+([./]\d+)+[a-z]?\b/g)].map(([text]) => text).sort((a, b) => b.length - a.length);
  const hotfix = title.match(/\bhot ?fix\b( #?\d+\b(?![./]))?/i)?.[0];
  return version && [version, hotfix?.toLowerCase().replace(/[ #]/g, "")].filter(Boolean).join(" ");
}

const daysApart = (a: Post, b: Post) => Math.abs(a.postedAt.getTime() - b.postedAt.getTime()) / DAY;
