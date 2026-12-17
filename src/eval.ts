// npm run eval                          shows what a run would cost, without calling the API
// npm run eval -- --yes                 scores the classifier on the tuning half
// npm run eval -- --final --yes         scores it on the other half
// npm run eval -- --effort medium --yes
//
// The labeled posts are split in two. Change the prompt using the tuning half only, then run
// the final half once. A score on posts the prompt was adjusted for would look better than
// it really is. "unsure" posts are left out.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_EFFORT, PROMPT_VERSION, estimateCost, readPosts, type PostRead, type PostToRead } from "./classifier.ts";
import { EFFORTS, MODEL, explainFailure, type Effort } from "./claude.ts";
import { openDb } from "./db.ts";
import { readLabelSet } from "./label-set.ts";
import { percent, score } from "./scores.ts";

const SCORES_FILE = new URL("../evals/patch-scores.json", import.meta.url);
const DETAILS_FILE = new URL("../.data/eval-details.json", import.meta.url);

const { values } = parseArgs({
  options: {
    final: { type: "boolean", default: false },
    yes: { type: "boolean", default: false },
    effort: { type: "string", default: DEFAULT_EFFORT },
    "max-cost": { type: "string", default: "0.50" },
  },
});
const effort = values.effort as Effort;
const maxCost = Number(values["max-cost"]);
if (!EFFORTS.includes(effort)) throw new Error(`--effort must be one of ${EFFORTS.join(", ")}`);
if (!(maxCost > 0)) throw new Error("--max-cost must be a dollar amount above 0");

const set = await readLabelSet();
if (!set) throw new Error('No labeled posts. Run "npm run label:pick" first.');
// The posts are already in a scrambled order, so every other one makes two fair halves.
const half = values.final ? "final" : "tuning";
const labeled = set.posts
  .filter((_, index) => (index % 2 === 1) === values.final)
  .filter((post) => post.label === "patch" || post.label === "not patch");

const db = await openDb();
const posts = await db
  .query<PostToRead>(
    `SELECT p.gid, g.name AS game, p.title, p.contents
     FROM posts p JOIN games g USING (appid) WHERE p.gid = ANY($1)`,
    [labeled.map((post) => post.gid)],
  )
  .finally(() => db.close());
if (posts.length < labeled.length) {
  throw new Error(`${labeled.length - posts.length} labeled posts aren't in the database. Run "npm run pull" first.`);
}

const estimate = estimateCost(posts);
console.log(
  `${posts.length} ${half} posts, ${MODEL}, ${effort} effort. Likely cost about $${estimate.likely.toFixed(2)}. ` +
    `It stops at $${maxCost.toFixed(2)}.`,
);
if (!values.yes) {
  console.log("Nothing was sent. Add --yes to run it.");
  process.exit();
}

const reads = new Map<string, PostRead>();
const problems: string[] = [];
const { cost, skipped } = await readPosts(new Anthropic(), posts, {
  effort,
  maxCost,
  onResult: (post, result) => {
    if (result.read) reads.set(post.gid, result.read);
    else problems.push(`${post.game}: ${post.title} (${result.problem})`);
    process.stdout.write(`\r${reads.size + problems.length} of ${posts.length}`);
  },
}).catch((error: unknown) => {
  console.error(`\n${explainFailure(error)}`);
  process.exit(1);
});
console.log(`\nCost: $${cost.toFixed(4)}`);

// Full answers stay out of git because they quote the posts.
const details = labeled.map((post) => ({ ...post, read: reads.get(post.gid) ?? null }));
await mkdir(new URL(".", DETAILS_FILE), { recursive: true });
await writeFile(DETAILS_FILE, JSON.stringify(details, null, 2) + "\n");
console.log("Full answers: .data/eval-details.json");

if (reads.size < posts.length) {
  for (const problem of problems) console.error(`No answer: ${problem}`);
  if (skipped > 0) console.error(`${skipped} posts weren't read because the cost limit was reached.`);
  console.error("No score, because some posts have no answer.");
  process.exit(1);
}

const results = details.map((post) => ({
  gid: post.gid,
  game: post.game,
  title: post.title,
  isPatch: post.label === "patch",
  guessedPatch: post.read!.isPatch,
  reason: post.read!.reason,
  keywordRule: post.keywordGuess === "patch",
}));
const classifier = score(results);
const keywordRule = score(results.map((post) => ({ isPatch: post.isPatch, guessedPatch: post.keywordRule })));
const answers = [...reads.values()];
const kept = answers.reduce((sum, read) => sum + read.changes.length, 0);
const dropped = answers.reduce((sum, read) => sum + read.dropped.length, 0);

console.table(
  Object.fromEntries(
    Object.entries({ classifier, "keyword rule": keywordRule }).map(([name, scores]) => [
      name,
      {
        "patches found": `${scores.found} of ${scores.patches} (${percent(scores.recall)})`,
        "right when it says patch": percent(scores.precision),
        "false alarms": scores.falseAlarms,
      },
    ]),
  ),
);
console.log(`Changes listed: ${kept}. Dropped because the quote wasn't in the post: ${dropped}.`);
for (const post of results.filter((post) => post.isPatch !== post.guessedPatch)) {
  console.log(`${post.isPatch ? "Missed" : "False alarm"}: ${post.game}: ${post.title}\n  ${post.reason}`);
}

// One entry per half, so a tuning run never replaces the final score.
const saved = JSON.parse(await readFile(SCORES_FILE, "utf8")) as Record<string, unknown>;
saved[half] = {
  date: new Date().toLocaleDateString("en-CA"),
  model: MODEL,
  effort,
  promptVersion: PROMPT_VERSION,
  costDollars: Number(cost.toFixed(4)),
  classifier,
  keywordRule,
  changes: { kept, dropped },
  wrong: results
    .filter((post) => post.isPatch !== post.guessedPatch)
    .map(({ gid, game, title, isPatch }) => ({ gid, game, title, label: isPatch ? "patch" : "not patch" })),
};
await writeFile(SCORES_FILE, JSON.stringify(saved, null, 2) + "\n");
console.log("Scores: evals/patch-scores.json");
