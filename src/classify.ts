// npm run classify                        shows how many posts are waiting and the cost
// npm run classify -- --yes               reads them and saves the answers
// npm run classify -- --since 2020-01-01  goes back further than the usual 3 years
//
// Safe to stop and rerun. Posts already read are skipped unless they were edited since.

import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { estimateCost } from "./classifier.ts";
import { MODEL, explainFailure } from "./claude.ts";
import { openDb } from "./db.ts";
import { getUnreadPosts } from "./post-reads.ts";
import { sortPosts, threeYearsAgo } from "./updater.ts";

const { values } = parseArgs({
  options: {
    since: { type: "string", default: threeYearsAgo() },
    yes: { type: "boolean", default: false },
    "max-cost": { type: "string", default: "1.00" },
  },
});
const maxCost = Number(values["max-cost"]);
if (!(maxCost > 0)) throw new Error("--max-cost must be a dollar amount above 0");

const db = await openDb();
try {
  const posts = await getUnreadPosts(db, values.since);
  const estimate = estimateCost(posts);
  console.log(
    `${posts.length} posts since ${values.since} to read with ${MODEL}. Likely cost about $${estimate.likely.toFixed(2)}. ` +
      `It stops at $${maxCost.toFixed(2)}.`,
  );
  if (!values.yes) {
    console.log("Nothing was sent. Add --yes to run it.");
  } else {
    const { saved, patches, cost, skipped } = await sortPosts(db, new Anthropic(), posts, {
      maxCost,
      onProblem: (problem) => {
        console.error(problem);
        process.exitCode = 1;
      },
    });
    console.log(`Read ${saved} posts: ${patches} patches, ${saved - patches} not. Cost: $${cost.toFixed(4)}.`);
    if (skipped > 0) console.log(`${skipped} are left because the cost limit was reached. Run it again to continue.`);
  }
} catch (error) {
  console.error(explainFailure(error));
  process.exitCode = 1;
} finally {
  await db.close();
}
