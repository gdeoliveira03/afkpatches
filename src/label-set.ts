// The labeled posts that the patch classifier gets scored against. Most labels came from AI.
// They live in evals/patch-labels.json: links, titles and labels, not the post text.

import { readFile, rename, writeFile } from "node:fs/promises";
import { CHANGE_WORDS, MIN_CHANGE_WORDS } from "./coverage.ts";
import type { Db } from "./db.ts";

export const LABELS = ["patch", "not patch", "unsure"] as const;
export type Label = (typeof LABELS)[number];

export type LabeledPost = {
  gid: string;
  game: string;
  title: string;
  url: string;
  /** The keyword rule's guess, used only to get a balanced mix. The labeling page hides it. */
  keywordGuess: "patch" | "not patch";
  label: Label | null;
  /** "ai" means Claude read the post and labeled it, so scores can say so. */
  labeledBy: "human" | "ai" | null;
};

export type LabelSet = { from: string; to: string; posts: LabeledPost[] };

const FILE = new URL("../evals/patch-labels.json", import.meta.url);

export async function readLabelSet(file: URL | string = FILE): Promise<LabelSet | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as LabelSet;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Writes a copy first, so a crash can't leave half a file and lose labels. */
export async function writeLabelSet(set: LabelSet, file: URL | string = FILE): Promise<void> {
  const copy = file instanceof URL ? new URL(`${file.href}.tmp`) : `${file}.tmp`;
  await writeFile(copy, JSON.stringify(set, null, 2) + "\n");
  await rename(copy, file);
}

/**
 * Picks the same number of posts per game, so Path of Exile's 350 posts don't drown out
 * everyone else. Just over half of each game's share are posts the keyword rule thinks are
 * patches, when it has that many. A plain random pick would hold too few real patches.
 * The order is scrambled but always the same for the same posts.
 */
export async function pickPosts(db: Db, from: string, to: string, total: number): Promise<LabelSet> {
  type Row = Omit<LabeledPost, "keywordGuess" | "label"> & { likely: boolean };
  const rows = await db.query<Row>(
    `SELECT p.gid, g.name AS game, p.title, p.url,
       (p.steam_patch_tag
         OR (SELECT count(*) FROM regexp_matches(p.contents, $1, 'gi')) >= $2) AS likely
     FROM posts p JOIN games g USING (appid)
     WHERE p.posted_at >= $3::date AND p.posted_at < $4::date
     ORDER BY md5(p.gid)`,
    [CHANGE_WORDS, MIN_CHANGE_WORDS, from, to],
  );

  const games = [...new Set(rows.map((row) => row.game))].sort();
  const picked = new Set<Row>();
  for (const [index, game] of games.entries()) {
    const share = Math.floor(total / games.length) + (index < total % games.length ? 1 : 0);
    const likely = rows.filter((row) => row.game === game && row.likely);
    const other = rows.filter((row) => row.game === game && !row.likely);
    const likelyFirst = likely.splice(0, Math.ceil(share * 0.55));
    // If one group runs out, the other fills the game's share.
    for (const row of [...likelyFirst, ...other, ...likely].slice(0, share)) picked.add(row);
  }
  if (picked.size < total) throw new Error(`Only found ${picked.size} of ${total} posts. Run "npm run pull" first.`);

  const posts = rows.filter((row) => picked.has(row)).map(({ likely, ...post }): LabeledPost => ({
    ...post,
    keywordGuess: likely ? "patch" : "not patch",
    label: null,
    labeledBy: null,
  }));
  return { from, to, posts };
}
