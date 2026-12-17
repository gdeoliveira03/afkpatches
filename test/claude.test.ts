import assert from "node:assert/strict";
import { test } from "node:test";
import { runWithinBudget } from "../src/claude.ts";

test("costs from requests running at the same time all count toward the limit", async () => {
  let started = 0;
  const task = async () => {
    started++;
    await new Promise((resolve) => setTimeout(resolve, 1));
    return 1;
  };
  const all = await runWithinBudget(Array(20).fill("x"), task, { maxCost: 100, concurrency: 5 });
  assert.deepEqual([all, started], [{ cost: 20, skipped: 0 }, 20]);

  // Requests already under way when the limit is reached still finish.
  const limited = await runWithinBudget(Array(50).fill("x"), task, { maxCost: 10, concurrency: 5 });
  assert.ok(limited.cost >= 10 && limited.cost < 15, `cost ${limited.cost}`);
  assert.equal(limited.cost + limited.skipped, 50);
});
