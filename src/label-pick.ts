// npm run label:pick: chooses the 150 posts to label. Only needed once; the list is committed.

import { openDb } from "./db.ts";
import { pickPosts, readLabelSet, writeLabelSet } from "./label-set.ts";

if (await readLabelSet()) {
  console.error("evals/patch-labels.json already exists. Delete it yourself if you really want to start over.");
  process.exit(1);
}

const db = await openDb();
try {
  // Three years, because v1 briefs cover recent patches.
  const set = await pickPosts(db, "2023-12-15", "2026-12-15", 150);
  await writeLabelSet(set);
  const counts: Record<string, { patch: number; "not patch": number }> = {};
  for (const post of set.posts) (counts[post.game] ??= { patch: 0, "not patch": 0 })[post.keywordGuess]++;
  console.log("Picked posts, by the keyword rule's guess:");
  console.table(counts);
} finally {
  await db.close();
}
