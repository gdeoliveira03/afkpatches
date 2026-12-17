// npm run update                     gets new posts and sorts them, for games.json
// npm run update -- --max-cost 1.00  spends more than the usual limit, like after adding games
//
// Sends new posts to Claude right away, so a scheduler can run it.

import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import games from "../games.json" with { type: "json" };
import { explainFailure } from "./claude.ts";
import { openDb } from "./db.ts";
import { USUAL_LIMIT, updateGames } from "./updater.ts";

const { values } = parseArgs({ options: { "max-cost": { type: "string", default: String(USUAL_LIMIT) } } });
const maxCost = Number(values["max-cost"]);
if (!(maxCost > 0)) throw new Error("--max-cost must be a dollar amount above 0");

const db = await openDb();
try {
  const problems = await updateGames(db, new Anthropic(), games, { maxCost });
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
} catch (error) {
  console.error(explainFailure(error));
  process.exitCode = 1;
} finally {
  await db.close();
}
