// npm run brief -- rust 2026-06-01         the biggest changes since that day
// npm run brief -- rust 2026-06-01 --all   every change, grouped by update
//
// The game can be part of its name or its Steam app ID.

import { parseArgs } from "node:util";
import { getBrief, type Brief } from "./brief.ts";
import { openDb } from "./db.ts";
import { findGame } from "./games.ts";
import { countChanges } from "./same-update.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { all: { type: "boolean", default: false } },
});
const since = positionals.pop();
const wanted = positionals.join(" ");
if (!since || !wanted) {
  console.error("Usage: npm run brief -- <game> <YYYY-MM-DD> [--all]");
  process.exit(1);
}

const day = (date: Date) => date.toISOString().slice(0, 10);

const db = await openDb();
try {
  const game = await findGame(db, wanted);
  print((await getBrief(db, game.appid, since))!);
} catch (error) {
  if (!(error instanceof RangeError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.close();
}

function print({ coverage, highlights, updates, outsideNotes, unsorted }: Brief): void {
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
  if (updates.length === 0) {
    console.log("No changes found in its Steam posts.");
  } else if (values.all) {
    for (const update of updates) {
      for (const post of [update, ...update.others]) {
        console.log(`${post === update ? "" : "Also in "}${day(post.postedAt)}  ${post.title}\n${post.url}`);
        for (const change of post.changes) console.log(`  [${change.size}] ${change.summary}`);
      }
      console.log();
    }
  } else {
    for (const { summary, size, source } of highlights) {
      console.log(`- ${summary}\n  ${size}, ${day(source.postedAt)}, ${source.title}\n  ${source.url}`);
    }
    const total = updates.reduce((sum, update) => sum + countChanges(update), 0);
    console.log(`\nFrom ${updates.length} updates with ${total} changes. Add --all to see every one.`);
  }
}
