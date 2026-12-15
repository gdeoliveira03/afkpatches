import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchLibrary, resolveSteamId } from "../src/library.ts";

const KEY = "SECRETKEY";
const ID = "76561197960435530";
const reply = (body: unknown, status = 200) => (async () => Response.json(body, { status })) as typeof fetch;
const noFetch = (async () => assert.fail("shouldn't call Steam")) as unknown as typeof fetch;

test("accepts an ID, a numbered link or a custom link", async () => {
  assert.equal(await resolveSteamId(ID, KEY, noFetch), ID);
  assert.equal(await resolveSteamId(`https://steamcommunity.com/profiles/${ID}/`, KEY, noFetch), ID);
  const found = reply({ response: { steamid: ID, success: 1 } });
  assert.equal(await resolveSteamId("https://steamcommunity.com/id/someone/", KEY, found), ID);
  const missing = reply({ response: { success: 42 } });
  await assert.rejects(resolveSteamId("https://steamcommunity.com/id/nobody", KEY, missing), /no profile/);
  await assert.rejects(resolveSteamId("https://example.com/id/x", KEY, noFetch), /Not a Steam profile/);
});

test("sorts by last played, and tells hidden dates from a hidden library", async () => {
  const games = [
    { appid: 1, name: "Never", playtime_forever: 0, rtime_last_played: 0 },
    { appid: 2, name: "Old", playtime_forever: 60, rtime_last_played: 1_600_000_000 },
    { appid: 3, name: "New", playtime_forever: 60, rtime_last_played: 1_700_000_000 },
    { appid: 4, name: "Hidden date", playtime_forever: 60 },
  ];
  const library = await fetchLibrary(ID, KEY, reply({ response: { games } }));
  assert.deepEqual(library?.map((g) => g.name), ["New", "Old", "Never", "Hidden date"]);
  assert.equal(library?.[2]?.lastPlayed, null);
  assert.equal(library?.[3]?.lastPlayed, null);
  assert.equal(await fetchLibrary(ID, KEY, reply({ response: {} })), null);
});

test("errors never contain the key", async () => {
  const offline = (async (url: URL) => { throw new Error(`failed ${url}`); }) as unknown as typeof fetch;
  for (const broken of [reply({}, 403), reply({}, 500), offline]) {
    await assert.rejects(fetchLibrary(ID, KEY, broken), (e: Error) => !String(e.stack).includes(KEY));
  }
});
