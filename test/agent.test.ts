import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { ask, type Progress } from "../src/agent.ts";
import { openDb, saveGame, savePosts } from "../src/db.ts";
import { indexPatches } from "../src/passages.ts";
import { getUnreadPosts, savePostRead } from "../src/post-reads.ts";

const game = { appid: 7, name: "Test Game" };

type Sent = Anthropic.MessageCreateParams;
type Reply = { content: object[]; stop_reason?: string };

const use = (name: string, input: object, id = "t1") => ({ type: "tool_use", id, name, input });
const reply = (covered: boolean, claims: { text: string; lines: number[] }[], note = "") =>
  ({ content: [{ type: "text", text: JSON.stringify({ covered, claims, note }) }], stop_reason: "end_turn" });

/** What the claim check sends back: the final text of each claim. */
const checked = (texts: string[], note = "") => {
  const claims = texts.map((text, i) => ({ claim: i + 1, problem: "", text }));
  return { content: [{ type: "text", text: JSON.stringify({ claims, note }) }], stop_reason: "end_turn" };
};

/** Runs a question against a small database, with scripted replies instead of the real API. */
async function play(replies: Reply[], question = "Is the bow weaker?") {
  const db = await openDb("memory://");
  try {
    await saveGame(db, game);
    await saveGame(db, { appid: 8, name: "Other Game" });
    await savePosts(db, ["1", "2"].map((gid) => ({
      gid, appid: gid === "2" ? 8 : 7, title: `Patch ${gid}`, url: `https://example.test/${gid}`,
      contents: "[h2]Weapons[/h2][list][*]Bow damage reduced by 10%[*]Sword is faster[/list]",
      postedAt: new Date("2026-03-01T12:00:00Z"), steamPatchTag: true,
    })));
    // The older one matches "arrow" better.
    await savePosts(db, [["7", "2024-01-01", "Axe\nNew\nSpear\nNew"], ["8", "2025-01-01", "Arrow speed and arrow range are higher"], ["9", "2025-06-01", "Arrow speed is back to normal, plus many small fixes"]]
      .map(([gid, day, contents]) => ({
        gid: gid!, appid: 7, title: `Patch ${gid}`, url: `https://example.test/${gid}`, contents: contents!,
        postedAt: new Date(`${day}T12:00:00Z`), steamPatchTag: true,
      })));
    for (const post of await getUnreadPosts(db, "2000-01-01")) {
      await savePostRead(db, post, {
        isPatch: true, reason: "r", dropped: [], changes: [{ size: "major", summary: "Bow is weaker", quote: "q" }],
      });
    }
    await indexPatches(db);

    const sent: Sent[] = [];
    const client = new Anthropic({
      apiKey: "fake", maxRetries: 0,
      fetch: async (_url, init) => {
        sent.push(JSON.parse(String(init?.body)) as Sent);
        const { content, stop_reason = "tool_use" } = replies[Math.min(sent.length, replies.length) - 1]!;
        return Response.json({
          id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason, stop_sequence: null,
          usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 400, cache_read_input_tokens: 1000 },
        });
      },
    });
    const progress: Progress[] = [];
    const result = await ask(client, db, { game, question, lastPlayed: "2026-01-01" }, { onProgress: (next) => progress.push(next) });
    return { result, sent, progress };
  } finally {
    await db.close();
  }
}

const toolResult = (sent: Sent | undefined, index = 0) =>
  (sent!.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[])[index]!;

const bowSearch = { content: [use("search_patches", { query: "bow", since: null, until: null })] };

test("looks up the notes, then answers with the exact lines and the official link", async () => {
  const thinking = { type: "thinking", thinking: "", signature: "s" };
  const { result, sent, progress } = await play([
    { content: [thinking, ...bowSearch.content] },
    reply(true, [{ text: "Bow damage went down 10%.", lines: [2, 1, 2] }], "The notes don't say why. It was patch 3."),
    checked(["Bow damage went down 10%."], "The notes don't say why."),
  ]);
  const patch = { gid: "1", title: "Patch 1", url: "https://example.test/1", postedAt: new Date("2026-03-01T12:00:00Z") };
  assert.deepEqual(result.answer, {
    covered: true,
    claims: [{ text: "Bow damage went down 10%.", citations: [{ ...patch, quote: "Weapons\n- Bow damage reduced by 10%" }] }],
    note: "The notes don't say why.",
  });
  // Three times 1000 new, 400 saved at 1.25 and 1000 reused at 0.1, at $0.10/M, plus 200 out at $0.50/M.
  assert.equal(result.cost.toFixed(6), "0.000780");
  assert.deepEqual(progress.map(({ cost, doing }) => [cost.toFixed(6), doing]), [
    ["0.000260", 'Searching for "bow"'],
    ["0.000520", "Checking the answer against the patch notes"],
  ]);

  assert.match(String(sent[0]!.messages[0]!.content), /Test Game[^]*2026-01-01[^]*Is the bow weaker\?/);
  // Claude's API rejects thinking that was changed or left out.
  assert.deepEqual((sent[1]!.messages[1]!.content as object[])[0], thinking);
  assert.equal(
    toolResult(sent[1]).content,
    "Patch 1 | 2026-03-01 | Patch 1\n1: Weapons\n2: - Bow damage reduced by 10%\n3: - Sword is faster",
  );
});

test("a claim is dropped unless it points to a line the tools returned", async () => {
  const answer = async (...claims: { text: string; lines: number[] }[]) =>
    (await play([bowSearch, reply(true, claims), checked(["The bow is weaker."])])).result.answer!;
  const real = { text: "The bow is weaker.", lines: [99, 2] };
  const mixed = await answer({ text: "The bow is great.", lines: [] }, { text: "So is the axe.", lines: [99] }, real);
  assert.deepEqual(mixed.claims.map((claim) => claim.text), ["The bow is weaker."]);
  // With nothing left to show, it doesn't count as an answer.
  assert.deepEqual(await answer({ text: "The bow is great.", lines: [99] }), { covered: false, claims: [], note: "" });
});

test("the claim check sees only the claims and their lines, and what it cuts is gone", async () => {
  const draft = reply(true, [{ text: "Bow damage went down 10% for good.", lines: [2] }, { text: "Swords are the best.", lines: [3] }]);
  const { result, sent } = await play([bowSearch, draft, checked(["Bow damage went down 10%.", ""])]);
  assert.deepEqual(result.answer?.claims.map((claim) => claim.text), ["Bow damage went down 10%."]);
  assert.equal(sent[2]!.messages.length, 1);
  assert.match(String(sent[2]!.messages[0]!.content), /for good\.<\/text>\n<cited patch="Patch 1" date="2026-03-01">\n- Bow damage reduced by 10%\n<\/cited>/);

  // A claim it skipped was never checked.
  const skipped = await play([bowSearch, draft, checked(["Bow damage went down 10%."])]);
  assert.equal(skipped.result.answer?.claims.length, 1);
  const marked = await play([bowSearch, draft, checked(["Bow damage went down 10%.", "Swords are the best.[REMOVE]"])]);
  assert.equal(marked.result.answer?.claims.length, 1);
  const nothingLeft = await play([bowSearch, draft, checked(["", ""])]);
  assert.equal(nothingLeft.result.answer?.covered, false);
  const failed = await play([bowSearch, draft, { content: [{ type: "text", text: "Looks good" }], stop_reason: "end_turn" }]);
  assert.equal(failed.result.answer, null);
});

test("two searches that return the same line don't repeat it in the quote", async () => {
  const { result } = await play([bowSearch, bowSearch, reply(true, [{ text: "The bow is weaker.", lines: [2, 5] }]), checked(["The bow is weaker."])]);
  assert.equal(result.answer?.claims[0]?.citations[0]?.quote, "- Bow damage reduced by 10%");

  // But a line the notes repeat, like a word in a table, stays.
  const axeSearch = { content: [use("search_patches", { query: "axe", since: null, until: null })] };
  const table = await play([axeSearch, reply(true, [{ text: "Axe and spear are new.", lines: [1, 2, 3, 4] }]), checked(["Axe and spear are new."])]);
  assert.equal(table.result.answer?.claims[0]?.citations[0]?.quote, "Axe\nNew\nSpear\nNew");
});

test("tools only show this game, and a bad request gets an explanation instead of a crash", async () => {
  const { sent } = await play([
    {
      content: [
        use("list_patches_since", { since: "2026-01-01" }, "a"),
        use("get_patch", { patch_id: "2" }, "b"),
        use("search_patches", { query: "bow", since: "March", until: null }, "c"),
        use("delete_everything", {}, "d"),
        use("search_patches", { query: "helicopter", since: null, until: null }, "e"),
      ],
    },
    reply(false, []),
  ]);
  const results = [0, 1, 2, 3, 4].map((index) => toolResult(sent[1], index));
  assert.deepEqual(results.map((result) => result.tool_use_id), ["a", "b", "c", "d", "e"]);
  assert.equal(results[0]!.content, "1 | 2026-03-01 | Patch 1\n- Bow is weaker\nThese are summaries, not evidence. Read a patch with get_patch before saying what it changed.");
  assert.deepEqual(results.map((result) => result.is_error ?? false), [false, true, true, true, false]);
  assert.equal(results[4]!.content, "No patch notes have those words.");
});

test("a newer patch comes before the one it replaced", async () => {
  const { sent } = await play([{ content: [use("search_patches", { query: "arrow", since: null, until: null })] }, reply(false, [])]);
  assert.deepEqual(String(toolResult(sent[1]).content).match(/^Patch \d/gm), ["Patch 9", "Patch 8"]);
});

test("it can't search forever, and a cut-off or garbled answer is a problem, not an answer", async () => {
  const endless = await play([{ content: [use("get_patch", { patch_id: "1" })] }]);
  // The last step doesn't allow tools, so the real model has to answer there.
  assert.deepEqual(endless.sent.map((body) => body.tool_choice?.type), [...Array(7).fill("auto"), "none"]);
  const cutOff = await play([{ ...reply(true, []), stop_reason: "max_tokens" }]);
  const garbled = await play([{ content: [{ type: "text", text: "The bow" }], stop_reason: "end_turn" }]);
  for (const { result } of [endless, cutOff, garbled]) {
    assert.equal(result.answer, null);
    assert.ok(result.cost > 0);
  }
});
