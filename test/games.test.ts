import assert from "node:assert/strict";
import { test } from "node:test";
import { slugOf } from "../src/games.ts";

test("page addresses are readable and unique for every listed game", async () => {
  const { default: games } = await import("../games.json", { with: { type: "json" } });
  const slugs = games.map((game) => slugOf(game.name));
  assert.equal(slugOf("Baldur's Gate 3"), "baldurs-gate-3");
  assert.equal(slugOf("No Man’s Sky!"), "no-mans-sky");
  assert.equal(new Set(slugs).size, games.length);
});
