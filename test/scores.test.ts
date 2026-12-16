import assert from "node:assert/strict";
import { test } from "node:test";
import { score } from "../src/scores.ts";

test("scores found patches and false alarms separately", () => {
  const guess = (isPatch: boolean, guessedPatch: boolean) => ({ isPatch, guessedPatch });
  const result = score([guess(true, true), guess(true, true), guess(true, true), guess(true, false), guess(false, true), guess(false, false)]);
  assert.deepEqual(result, { posts: 6, patches: 4, found: 3, falseAlarms: 1, recall: 0.75, precision: 0.75 });
  assert.equal(score([guess(false, false)]).precision, 0);
});
