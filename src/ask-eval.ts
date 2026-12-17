// npm run ask:eval                    shows what a run would cost, without calling the API
// npm run ask:eval -- --yes           scores the agent on the tuning half of the questions
// npm run ask:eval -- --final --yes   scores it on the other half
//
// Change the agent using the tuning half only, then run the final half once, for the same reason
// as in eval.ts.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { AGENT_EFFORT, AGENT_VERSION, ask } from "./agent.ts";
import { JUDGE, findMistake, judgeCitations, readQuestions, type TestQuestion, type Verdict } from "./answer-check.ts";
import type { Answer } from "./claim-check.ts";
import { EFFORTS, MODEL, explainFailure, isOneOff, runWithinBudget, type Effort } from "./claude.ts";
import { openDb, type Game } from "./db.ts";
import { indexPatches } from "./passages.ts";
import { percent } from "./scores.ts";

const SCORES_FILE = new URL("../evals/question-scores.json", import.meta.url);
const DETAILS_FILE = new URL("../.data/ask-eval-details.json", import.meta.url);
/** Dollars per question, rounded up from the tuning runs. */
const LIKELY_COST = { agent: 0.002, judge: 0.004 };

const { values } = parseArgs({
  options: {
    final: { type: "boolean", default: false },
    yes: { type: "boolean", default: false },
    effort: { type: "string", default: AGENT_EFFORT },
    "max-cost": { type: "string", default: "1.00" },
  },
});
const effort = values.effort as Effort;
const maxCost = Number(values["max-cost"]);
if (!EFFORTS.includes(effort)) throw new Error(`--effort must be one of ${EFFORTS.join(", ")}`);
if (!(maxCost > 0)) throw new Error("--max-cost must be a dollar amount above 0");

const half = values.final ? "final" : "tuning";
const { questions: allQuestions, notesUntil } = await readQuestions();
const questions = allQuestions.filter((question) => question.half === half);
const likely = questions.length * (LIKELY_COST.agent + LIKELY_COST.judge);
console.log(
  `${questions.length} ${half} questions. ${MODEL} answers at ${effort} effort and ${JUDGE} checks the citations. ` +
    `Likely cost about $${likely.toFixed(2)}. It stops at $${maxCost.toFixed(2)}.`,
);
if (!values.yes) {
  console.log("Nothing was sent. Add --yes to run it.");
  process.exit();
}

type Result = {
  question: TestQuestion;
  answer: Answer | null;
  /** Why there's no score for this question. */
  problem: string | null;
  mistake: string | null;
  verdicts: Verdict[];
  searches: string[];
  agentCost: number;
  judgeCost: number;
};
const results: Result[] = [];

const client = new Anthropic();
const db = await openDb();
const games = new Map((await db.query<Game>("SELECT appid, name FROM games")).map((game) => [game.name, game]));
await indexPatches(db);

const { cost, skipped } = await runWithinBudget(questions, async (question) => {
  const game = games.get(question.game);
  if (!game) throw new Error(`${question.game} isn't in the database. Run "npm run pull" first.`);
  const result: Result = { question, answer: null, problem: null, mistake: null, verdicts: [], searches: [], agentCost: 0, judgeCost: 0 };
  try {
    const asked = await ask(client, db, { ...question, game }, { effort });
    result.agentCost = asked.cost;
    result.searches = asked.searches;
    if (asked.answer) {
      result.answer = asked.answer;
      result.mistake = findMistake(question, asked.answer);
      const judged = await judgeCitations(client, question, asked.answer);
      result.judgeCost = judged.cost;
      if (judged.verdicts) result.verdicts = judged.verdicts;
      else result.problem = "the judge gave no usable answer";
    } else {
      result.problem = asked.problem;
    }
  } catch (error) {
    if (!isOneOff(error)) throw error;
    result.problem = error.message;
  }
  results.push(result);
  process.stdout.write(`\r${results.length} of ${questions.length}`);
  return result.agentCost + result.judgeCost;
}, { maxCost })
  .catch((error: unknown) => {
    console.error(`\n${explainFailure(error)}`);
    process.exit(1);
  })
  .finally(() => db.close());
console.log(`\nCost: $${cost.toFixed(4)}`);

// Full answers stay out of git because they quote the posts.
await mkdir(new URL(".", DETAILS_FILE), { recursive: true });
await writeFile(DETAILS_FILE, JSON.stringify(results, null, 2) + "\n");
console.log("Full answers: .data/ask-eval-details.json");

const problems = results.filter((result) => result.problem !== null);
if (problems.length > 0 || skipped > 0) {
  for (const { question, problem } of problems) console.error(`No score: ${question.game}: ${question.question} (${problem})`);
  if (skipped > 0) console.error(`${skipped} questions weren't asked because the cost limit was reached.`);
  console.error("No score, because some questions have no answer.");
  process.exit(1);
}

const count = (answerable: boolean) => {
  const asked = results.filter((result) => result.question.answerable === answerable);
  return { right: asked.filter((result) => result.mistake === null).length, of: asked.length };
};
const verdicts = results.flatMap((result) => result.verdicts);
const supported = verdicts.filter((verdict) => verdict.verdict === "supported").length;
const unsupported = verdicts.filter((verdict) => verdict.verdict === "not supported").length;
const scores = {
  answered: count(true),
  declined: count(false),
  claims: { supported, of: supported + unsupported },
  costPerQuestion: results.reduce((sum, result) => sum + result.agentCost, 0) / results.length,
};

console.table({
  "answered right": { score: `${scores.answered.right} of ${scores.answered.of}`, target: "" },
  "declined right": { score: `${scores.declined.right} of ${scores.declined.of}`, target: "9 of 10 over both halves" },
  "claims backed by their source": {
    score: `${supported} of ${scores.claims.of} (${percent(supported / scores.claims.of)})`, target: "95%",
  },
  "cost per question": { score: `$${scores.costPerQuestion.toFixed(4)}`, target: "under $0.01" },
});
for (const { question, mistake, verdicts } of results) {
  if (mistake) console.log(`Wrong: ${question.game}: ${question.question}\n  ${mistake}`);
  for (const { verdict, reason } of verdicts) {
    if (verdict === "not supported") console.log(`Not backed up: ${question.game}: ${question.question}\n  ${reason}`);
  }
}

// One entry per half, so a tuning run never replaces the final score.
const saved: Record<string, unknown> = existsSync(SCORES_FILE) ? JSON.parse(await readFile(SCORES_FILE, "utf8")) : {};
saved[half] = {
  date: new Date().toLocaleDateString("en-CA"),
  model: MODEL,
  effort,
  agentVersion: AGENT_VERSION,
  judge: JUDGE,
  notesUntil,
  costDollars: Number(cost.toFixed(4)),
  ...scores,
  wrong: results.filter((result) => result.mistake).map(({ question, mistake }) => ({ game: question.game, question: question.question, mistake })),
};
await writeFile(SCORES_FILE, JSON.stringify(saved, null, 2) + "\n");
console.log("Scores: evals/question-scores.json");
