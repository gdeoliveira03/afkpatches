// npm run coverage: which games still post patch notes on Steam.

import { getCoverage } from "./coverage.ts";
import { openDb } from "./db.ts";

const db = await openDb();
try {
  console.table(
    (await getCoverage(db)).map((game) => ({
      game: game.name,
      coverage: game.level,
      last_patch_notes: game.lastPatchNotes?.toISOString().slice(0, 10) ?? "none found",
    })),
  );
} finally {
  await db.close();
}
