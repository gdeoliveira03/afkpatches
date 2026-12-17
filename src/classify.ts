// npm run classify                        shows how many posts are waiting and the cost
// npm run classify -- --yes               reads them and saves the answers
// npm run classify -- --since 2020-01-01  goes back further than the usual 3 years
//
// Safe to stop and rerun. Posts already read are skipped unless they were edited since.

import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { estimateCost, readPosts } from "./classifier.ts";
import { MODEL, explainFailure } from "./claude.ts";
import { openDb } from "./db.ts";
import { indexPatches } from "./passages.ts";
import { getUnreadPosts, savePostRead } from "./post-reads.ts";

const threeYearsAgo = new Date();
threeYearsAgo.setUTCFullYear(threeYearsAgo.getUTCFullYear() - 3);
const { values } = parseArgs({
  options: {
    since: { type: "string", default: threeYearsAgo.toISOString().slice(0, 10) },
    yes: { type: "boolean", default: false },
    "max-cost": { type: "string", default: "1.00" },
  },
});
const maxCost = Number(values["max-cost"]);
if (!(maxCost > 0)) throw new Error("--max-cost must be a dollar amount above 0");

const db = await openDb();
try {
  const posts = new Map((await getUnreadPosts(db, values.since)).map((post) => [post.gid, post]));
  const estimate = estimateCost([...posts.values()]);
  console.log(
    `${posts.size} posts since ${values.since} to read with ${MODEL}. Likely cost about $${estimate.likely.toFixed(2)}. ` +
      `It stops at $${maxCost.toFixed(2)}.`,
  );
  if (!values.yes) {
    console.log("Nothing was sent. Add --yes to run it.");
  } else {
    let saved = 0;
    let patches = 0;
    const { cost, skipped } = await readPosts(new Anthropic(), [...posts.values()], {
      maxCost,
      onResult: async (post, result) => {
        if (!result.read) {
          console.error(`No answer: ${post.game}: ${post.title} (${result.problem})`);
          process.exitCode = 1;
          return;
        }
        await savePostRead(db, posts.get(post.gid)!, result.read);
        saved++;
        if (result.read.isPatch) patches++;
      },
    });
    await indexPatches(db);
    console.log(`Read ${saved} posts: ${patches} patches, ${saved - patches} not. Cost: $${cost.toFixed(4)}.`);
    if (skipped > 0) console.log(`${skipped} are left because the cost limit was reached. Run it again to continue.`);
  }
} catch (error) {
  console.error(explainFailure(error));
  process.exitCode = 1;
} finally {
  await db.close();
}
