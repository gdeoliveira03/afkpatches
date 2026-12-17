// npm run ask -- rust "are workbenches still needed?"
// npm run ask -- rust "what did I miss?" --since 2026-06-01
//
// Asks Claude, so each question costs a fraction of a cent. The game can be part of its name or
// its Steam app ID.

import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { ask, type AskResult } from "./agent.ts";
import { explainFailure } from "./claude.ts";
import { openDb } from "./db.ts";
import { findGame } from "./games.ts";
import { indexPatches } from "./passages.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { since: { type: "string" } } });
const question = positionals.pop();
if (!question || positionals.length === 0) {
  console.error('Usage: npm run ask -- <game> "<question>" [--since YYYY-MM-DD]');
  process.exit(1);
}

const db = await openDb();
try {
  const game = await findGame(db, positionals.join(" "));
  await indexPatches(db);
  print(await ask(new Anthropic(), db, { game, question, lastPlayed: values.since }));
} catch (error) {
  console.error(error instanceof RangeError ? error.message : explainFailure(error));
  process.exitCode = 1;
} finally {
  await db.close();
}

function print(result: AskResult): void {
  for (const search of result.searches) console.log(`  ${search}`);
  if (!result.answer) {
    console.error(`\nNo answer: ${result.problem}`);
    process.exitCode = 1;
  } else {
    const { covered, claims, note } = result.answer;
    console.log(covered ? "" : "\nThe patch notes don't cover this.");
    for (const { text, citations } of claims) {
      console.log(`- ${text}`);
      for (const { title, postedAt, url, quote } of citations) {
        console.log(`    ${title}, ${postedAt.toISOString().slice(0, 10)}\n    ${url}\n    > ${quote.replaceAll("\n", "\n    > ")}`);
      }
    }
    if (note) console.log(`\n${note}`);
  }
  console.log(`\nCost: $${result.cost.toFixed(4)}`);
}
