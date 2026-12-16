// npm run brief -- rust 2026-06-01         the biggest changes since that day
// npm run brief -- rust 2026-06-01 --all   every change, grouped by patch
//
// The game can be part of its name or its Steam app ID.

import { parseArgs } from "node:util";
import { getBrief, type Brief } from "./brief.ts";
import { openDb, type Game } from "./db.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { all: { type: "boolean", default: false } },
});
const since = positionals.pop();
const wanted = positionals.join(" ").toLowerCase();
if (!since || !wanted) {
  console.error("Usage: npm run brief -- <game> <YYYY-MM-DD> [--all]");
  process.exit(1);
}

const day = (date: Date) => date.toISOString().slice(0, 10);

const db = await openDb();
try {
  const games = await db.query<Game>("SELECT appid, name FROM games ORDER BY name");
  const matches = games.filter((game) => String(game.appid) === wanted || game.name.toLowerCase().includes(wanted));
  if (matches.length !== 1) {
    const found = matches.length > 0 ? matches : games;
    throw new RangeError(`Pick one game: ${found.map((game) => game.name).join(", ")}`);
  }
  print((await getBrief(db, matches[0]!.appid, since))!);
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.close();
}

function print({ coverage, highlights, patches, outsideNotes, unsorted }: Brief): void {
  console.log(`\n${coverage.name}: what changed since ${since}\n`);
  if (coverage.level === "announcements only") {
    console.log("This game hasn't posted detailed patch notes on Steam in the last year, so fixes and balance changes may be missing.\n");
  }
  if (unsorted > 0) {
    console.log(`${unsorted} posts from this period haven't been sorted yet, so changes may be missing.\n`);
  }
  if (outsideNotes.length > 0) {
    console.log("The full notes for these updates aren't on Steam, so their biggest changes may be missing below:");
    const shown = values.all ? outsideNotes : outsideNotes.slice(0, 5);
    for (const { title, postedAt, notesUrl } of shown) console.log(`- ${day(postedAt)}, ${title}\n  ${notesUrl}`);
    if (shown.length < outsideNotes.length) console.log(`- and ${outsideNotes.length - shown.length} more`);
    console.log();
  }
  if (patches.length === 0) {
    console.log("No changes found in its Steam posts.");
  } else if (values.all) {
    for (const patch of patches) {
      console.log(`${day(patch.postedAt)}  ${patch.title}\n${patch.url}`);
      for (const change of patch.changes) console.log(`  [${change.size}] ${change.summary}`);
      console.log();
    }
  } else {
    for (const { summary, size, source } of highlights) {
      console.log(`- ${summary}\n  ${size}, ${day(source.postedAt)}, ${source.title}\n  ${source.url}`);
    }
    const total = patches.reduce((sum, patch) => sum + patch.changes.length, 0);
    console.log(`\nFrom ${patches.length} patches with ${total} changes. Add --all to see every one.`);
  }
}
