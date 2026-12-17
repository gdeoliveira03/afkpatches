import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchPosts } from "../src/steam.ts";

type Item = { gid: string; title: string; url: string; contents: string; date: number; tags?: string[] };

const item = (gid: string, date: number, extra: Partial<Item> = {}): Item => ({
  gid, date, title: `Post ${gid}`, url: `https://example.test/${gid}`, contents: "text", ...extra,
});

/** Acts like Steam: newest first, `enddate` inclusive, at most `count` items. */
function fakeSteam(all: Item[]): { fetch: typeof fetch; calls: () => number } {
  let calls = 0;
  const fake = async (input: string | URL | Request) => {
    calls++;
    const params = new URL(String(input)).searchParams;
    const end = Number(params.get("enddate") ?? Infinity);
    const newsitems = all.filter((i) => i.date <= end).slice(0, Number(params.get("count")));
    return Response.json({ appnews: { newsitems, count: all.length } });
  };
  return { fetch: fake as typeof fetch, calls: () => calls };
}

const fast = { delayMs: 0, retryMs: 0 };

test("pages through everything, including posts that share a second", async () => {
  const all = [item("6", 60), item("5", 50), item("4", 40), item("3", 40), item("2", 40), item("1", 10)];
  const { posts, expected } = await fetchPosts(1, { ...fast, pageSize: 4, fetch: fakeSteam(all).fetch });
  assert.deepEqual(posts.map((p) => p.gid), ["6", "5", "4", "3", "2", "1"]);
  assert.equal(expected, 6);
});

test("still finishes when a whole page shares one second", async () => {
  const all = [item("4", 40), item("3", 40), item("2", 20), item("1", 10)];
  const { posts } = await fetchPosts(1, { ...fast, pageSize: 2, fetch: fakeSteam(all).fetch });
  assert.deepEqual(posts.map((p) => p.gid), ["4", "3", "2", "1"]);
});

test("stops paging once it reaches posts from before `since`", async () => {
  const all = [item("6", 60), item("5", 50), item("4", 40), item("3", 30), item("2", 20), item("1", 10)];
  const steam = fakeSteam(all);
  const { posts } = await fetchPosts(1, { ...fast, pageSize: 2, since: new Date(40_000), fetch: steam.fetch });
  assert.deepEqual(posts.map((p) => p.gid), ["6", "5", "4"]);
  assert.equal(steam.calls(), 3);
});

test("handles a game with no posts", async () => {
  const { posts } = await fetchPosts(1, { ...fast, fetch: fakeSteam([]).fetch });
  assert.deepEqual(posts, []);
});

test("reads Steam's patch tag, the date, and strips NUL characters", async () => {
  const all = [item("2", 1_700_000_000, { tags: ["patchnotes"], contents: "a\0b" }), item("1", 5)];
  const { posts } = await fetchPosts(1, { ...fast, fetch: fakeSteam(all).fetch });
  assert.equal(posts[0]?.steamPatchTag, true);
  assert.equal(posts[0]?.contents, "ab");
  assert.equal(posts[0]?.postedAt.toISOString(), "2023-11-14T22:13:20.000Z");
  assert.equal(posts[1]?.steamPatchTag, false);
});

test("retries a server error, but not a 403", async () => {
  const steam = fakeSteam([item("1", 1)]);
  let failures = 2;
  const flaky = (async (input: string | URL | Request) =>
    failures-- > 0 ? new Response("", { status: 503 }) : steam.fetch(input)) as typeof fetch;
  assert.equal((await fetchPosts(1, { ...fast, fetch: flaky })).posts.length, 1);

  let calls = 0;
  const forbidden = (async () => (calls++, new Response("", { status: 403 }))) as typeof fetch;
  await assert.rejects(fetchPosts(1, { ...fast, fetch: forbidden }), /HTTP 403/);
  assert.equal(calls, 1);
});
