import assert from "node:assert/strict";
import { test } from "node:test";
import { mergePosts, type Post } from "../src/same-update.ts";

/** Posts go in newest first, like the real ones. Each result is a main title and the titles merged into it. */
function merge(...posts: { title: string; date: string; changes: string[]; tag?: boolean }[]) {
  return mergePosts(posts.map(({ title, date, changes, tag = false }): Post => ({
    title, url: `https://example.test/${title}`, postedAt: new Date(date), steamPatchTag: tag,
    changes: changes.map((summary) => ({ size: "medium", summary, quote: "q" })),
  })));
}
const titles = (updates: ReturnType<typeof merge>) =>
  updates.map(({ title, others }) => [title, ...others.map((other) => other.title)]);

const NOTES = [
  "Peace deals can include gold and influence alongside settlements.",
  "Hotseat multiplayer lets friends share one device.",
  "Fixed Machu Pikchu becoming uncapturable behind walls.",
  "Corsairs can be purchased after researching shipbuilding.",
];

test("the teaser, the notes and the recap of one update become one, with the notes first", () => {
  const updates = merge(
    { title: "This Month: July Recap", date: "2026-07-31", changes: ["Peace deals include gold and influence.", "Hotseat multiplayer for friends on one device.", "Corsairs can be purchased again after shipbuilding."] },
    { title: "Update 1.4.2 Notes", date: "2026-07-28", changes: NOTES },
    { title: "Update 1.4.2 is coming", date: "2026-07-21", changes: [NOTES[0]!, NOTES[1]!, "Three leaders get a new portrait."] },
  );
  assert.deepEqual(titles(updates), [["Update 1.4.2 Notes", "This Month: July Recap", "Update 1.4.2 is coming"]]);
  assert.deepEqual(updates[0]!.changes.length, 4);
  assert.deepEqual(updates[0]!.others.map((post) => post.changes.map((change) => change.summary)), [[], ["Three leaders get a new portrait."]]);
});

test("a tagged beta doesn't stand for the update once it's released", () => {
  assert.deepEqual(titles(merge(
    { title: "V3.2.0 Stable", date: "2026-08-26", changes: NOTES },
    { title: "V3.2.0 EXP", date: "2026-08-19", changes: NOTES, tag: true },
  )), [["V3.2.0 Stable", "V3.2.0 EXP"]]);
});

test("separate patches stay apart, even if some of their fixes read the same", () => {
  const apart = (...posts: Parameters<typeof merge>) => assert.equal(merge(...posts).length, posts.length);
  const crash = "Fixed a crash when opening the map.";
  // Hotfixes of one version.
  apart({ title: "1.1 Hot Fix 8", date: "2026-05-16", changes: [...NOTES.slice(0, 2), crash] }, { title: "1.1 Hot Fix 5", date: "2026-05-07", changes: [...NOTES.slice(2), crash] });
  // Both are patch notes, and one only has a fix the other one has too.
  apart({ title: "Update Released", date: "2026-05-25", changes: [crash], tag: true }, { title: "Update Released ", date: "2026-05-22", changes: [...NOTES, crash], tag: true });
  // The longest number is the version.
  apart({ title: "1.2 Fixes v1.2.3.1", date: "2026-06-24", changes: [...NOTES.slice(0, 2), crash] }, { title: "1.2 Fixes v1.2.3.0", date: "2026-06-11", changes: [NOTES[0]!, NOTES[1]!, "Trains stop at stations."] });
  // Several changes matching the same line only count once.
  apart({ title: "August", date: "2026-08-03", changes: ["Updated Shelter to the latest Workshop version.", ...NOTES] }, { title: "July", date: "2026-07-28", changes: ["Boulder", "Fachwerk", "El Dorado"].map((map) => `Updated ${map} to the latest Workshop version.`) });
  // More than a month apart.
  apart({ title: "Season 2", date: "2026-08-03", changes: NOTES }, { title: "Season 1", date: "2026-06-03", changes: NOTES });
});
