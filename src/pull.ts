// npm run pull            every game in games.json
// npm run pull -- 252490  only these app IDs (they must be in games.json)

import { readFile } from "node:fs/promises";
import { openDb, saveGame, savePosts, type Game } from "./db.ts";
import { fetchAllPosts } from "./steam.ts";

const games = JSON.parse(await readFile(new URL("../games.json", import.meta.url), "utf8")) as Game[];
const wanted = process.argv.slice(2).map(Number);
const unknown = wanted.filter((appid) => !games.some((game) => game.appid === appid));
if (unknown.length > 0) {
  console.error(`Not in games.json: ${unknown.join(", ")}`);
  process.exit(1);
}
const selected = wanted.length > 0 ? games.filter((game) => wanted.includes(game.appid)) : games;

const db = await openDb();
try {
  for (const game of selected) {
    try {
      const { posts, expected } = await fetchAllPosts(game.appid);
      await saveGame(db, game);
      const { added, edited } = await savePosts(db, posts);
      console.log(`${game.name}: ${posts.length} posts (${added} new, ${edited} edited)`);
      if (posts.length < expected) {
        console.warn(`  Steam lists ${expected}, so ${expected - posts.length} are missing`);
        process.exitCode = 1;
      }
    } catch (error) {
      // One bad game shouldn't stop the rest, but the run still counts as failed.
      console.error(`${game.name}: failed. ${error instanceof Error ? error.message : error}`);
      process.exitCode = 1;
    }
  }
} finally {
  await db.close();
}
