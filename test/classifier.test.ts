import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { readPost, readPosts, type PostToRead, type ReadResult } from "../src/classifier.ts";

const post = (gid: string, contents = "[list][*]Fixed the “door” bug[*]AK damage reduced[/list]"): PostToRead => ({
  gid, game: "Test Game", title: `Post ${gid}`, contents,
});

const reply = (answer: unknown, extra: object = {}) =>
  Response.json({
    id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5",
    // Haiku can think first, so the answer isn't always the first block.
    content: [
      { type: "thinking", thinking: "", signature: "s" },
      { type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) },
    ],
    stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 200 }, ...extra,
  });

/** The real SDK with the network swapped out, so no test can spend money. */
const fakeClient = (respond: (body: Anthropic.MessageCreateParams) => Response) =>
  new Anthropic({
    apiKey: "fake", maxRetries: 0,
    fetch: async (_url, init) => respond(JSON.parse(String(init?.body))),
  });

const change = (quote: string) => ({ summary: "s", size: "minor", quote });

test("keeps changes the post backs up and drops ones it doesn't", async () => {
  let sent: Anthropic.MessageCreateParams | undefined;
  const client = fakeClient((body) => {
    sent = body;
    return reply({
      reason: "Lists fixes", is_patch: true,
      changes: [change('- fixed the "door"  bug'), change('Fixed the "door" bug - AK damage reduced'), change("New map added"), change(" ")],
    });
  });
  const result = await readPost(client, post("1"));
  assert.ok(result.read);
  assert.equal(result.read.isPatch, true);
  assert.deepEqual(result.read.changes.map((c) => c.quote), ['- fixed the "door"  bug', 'Fixed the "door" bug - AK damage reduced']);
  assert.deepEqual(result.read.dropped.map((c) => c.quote), ["New map added", " "]);
  assert.equal(result.cost.toFixed(6), "0.000200"); // 1000 in at $0.10/M + 200 out at $0.50/M

  assert.equal(sent?.model, "claude-haiku-5-5");
  assert.equal(sent?.output_config?.effort, "low");
  assert.equal(sent?.output_config?.format?.type, "json_schema");
  assert.match(String(sent?.messages[0]?.content), /<game>Test Game<\/game>[^]*- AK damage reduced/);
});

test("a post that isn't a patch never has changes", async () => {
  const client = fakeClient(() => reply({ reason: "News", is_patch: false, changes: [change("AK damage reduced")] }));
  const { read } = await readPost(client, post("1"));
  assert.deepEqual([read?.isPatch, read?.changes, read?.dropped], [false, [], []]);
});

test("declined, cut off and garbled answers count as no answer but still cost money", async () => {
  const replies = [reply("", { stop_reason: "refusal" }), reply('{"rea', { stop_reason: "max_tokens" }), reply("hello")];
  for (const response of replies) {
    const result = await readPost(fakeClient(() => response), post("1"));
    assert.equal(result.read, null);
    assert.ok(result.cost > 0);
  }
});

test("one failed post doesn't stop the rest, but a bad key does", async () => {
  const error = (status: number) => Response.json({ type: "error", error: { type: "x", message: "no" } }, { status });
  const run = async (status: number) => {
    const results: ReadResult[] = [];
    let calls = 0;
    const client = fakeClient(() => (++calls === 2 ? error(status) : reply({ reason: "r", is_patch: false, changes: [] })));
    const posts = ["1", "2", "3", "4"].map((gid) => post(gid));
    const done = readPosts(client, posts, { maxCost: 1, concurrency: 1, onResult: (_, result) => void results.push(result) });
    await done.catch(() => {});
    return { done, results, calls };
  };
  const overloaded = await run(529);
  assert.deepEqual(overloaded.results.map((result) => result.read !== null), [true, false, true, true]);
  const badKey = await run(401);
  await assert.rejects(badKey.done, Anthropic.AuthenticationError);
  assert.equal(badKey.calls, 2);
});

test("stops at the cost limit and says how many posts are left", async () => {
  const client = fakeClient(() => reply({ reason: "r", is_patch: false, changes: [] })); // $0.0002 each
  const posts = ["1", "2", "3", "4", "5"].map((gid) => post(gid));
  const { cost, skipped } = await readPosts(client, posts, { maxCost: 0.0003, concurrency: 1, onResult: () => {} });
  assert.equal(cost.toFixed(4), "0.0004");
  assert.equal(skipped, 3);
});
