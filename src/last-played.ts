// npm run last-played -- <your profile link> <friend's profile link>
//
// Answers one question: does Steam share last-played dates for people other than the key's
// owner? Only counts are printed for the friend, never their games.

import { fetchLibrary, resolveSteamId } from "./library.ts";

const key = process.env.STEAM_API_KEY?.trim();
const profiles = process.argv.slice(2);
if (!key) fail("STEAM_API_KEY is empty. Paste your key into the .env file and save it.");
if (profiles.length === 0) fail("Add a profile link: npm run last-played -- https://steamcommunity.com/id/yourname");

try {
  for (const [index, profile] of profiles.entries()) {
    const isOwner = index === 0;
    console.log(`\n${isOwner ? "You" : `Friend ${index}`}`);
    const games = await fetchLibrary(await resolveSteamId(profile, key), key);
    if (!games) {
      console.log("  RESULT: library hidden. Set Game details to Public, wait a minute, and rerun.");
      continue;
    }
    const played = games.filter((game) => game.minutesPlayed > 0);
    const dated = games.filter((game) => game.lastPlayed);
    console.log(`  ${games.length} games, ${played.length} with playtime, ${dated.length} with a last-played date`);
    if (dated.length > 0) {
      console.log("  RESULT: works, Steam shares last-played dates for this profile.");
      if (isOwner) {
        console.log("  Check these look right:");
        for (const game of dated.slice(0, 3)) {
          console.log(`    ${game.lastPlayed!.toLocaleDateString("en-CA")}  ${game.name}`);
        }
      }
    } else if (played.length > 0) {
      console.log("  RESULT: no dates. Steam shares playtime but not last-played dates for this profile.");
    } else {
      console.log("  RESULT: unclear, no playtime is visible. Untick \"Always keep my total playtime private\" and rerun.");
    }
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
