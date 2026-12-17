import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb, saveGame } from "../src/db.ts";
import { findGame, listGames, slugOf } from "../src/games.ts";

test("page addresses are readable and unique for every listed game", async () => {
  const { default: games } = await import("../games.json", { with: { type: "json" } });
  const slugs = games.map((game) => slugOf(game.name));
  assert.equal(slugOf("Baldur's Gate 3"), "baldurs-gate-3");
  assert.equal(slugOf("No Man’s Sky!"), "no-mans-sky");
  assert.equal(new Set(slugs).size, games.length);
});

test("commands find a game by ID, full name or part of one", async () => {
  const db = await openDb("memory://");
  try {
    for (const [appid, name] of [[1, "Path of Exile"], [2, "Path of Exile 2"], [3, "Rust"]] as const) await saveGame(db, { appid, name });
    const found = async (wanted: string) => (await findGame(db, wanted)).appid;
    assert.deepEqual([await found("path of exile"), await found("exile 2"), await found("3")], [1, 2, 3]);
    await assert.rejects(findGame(db, "exile"), /Pick one game: Path of Exile, Path of Exile 2$/);
  } finally {
    await db.close();
  }
});

test("the game list ignores capitals when sorting", async () => {
  const db = await openDb("memory://");
  try {
    for (const [appid, name] of [[1, "Rust"], [2, "ARC Raiders"], [3, "Apex Legends"]] as const) await saveGame(db, { appid, name });
    assert.deepEqual((await listGames(db)).map((game) => game.name), ["Apex Legends", "ARC Raiders", "Rust"]);
  } finally {
    await db.close();
  }
});
