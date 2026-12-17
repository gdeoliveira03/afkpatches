import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import type { Answer } from "../src/claim-check.ts";
import { findMistake, judgeCitations, readQuestions, type TestQuestion } from "../src/answer-check.ts";

const question: TestQuestion = {
  half: "tuning", game: "Test Game", question: "Is the bow weaker?", answerable: true, sources: ["1", "2"], mentions: ["10 ?%", "bow"],
};
const answer = (text: string, gid?: string, covered = true): Answer => ({
  covered,
  claims: [{
    text,
    citations: gid ? [{ gid, title: "Patch", url: "https://example.test", postedAt: new Date("2026-03-01"), quote: "- Bow damage reduced by 10%" }] : [],
  }],
  note: "",
});

test("a right answer cites an expected patch and has every key fact", () => {
  assert.equal(findMistake(question, answer("Yes, the Bow lost 10 % damage.", "2")), null);
  assert.equal(findMistake(question, answer("The bow lost 10%.", "3")), "didn't cite an expected patch");
  assert.equal(findMistake(question, answer("The bow got weaker.", "1")), "didn't mention 10 ?%");
  assert.equal(findMistake(question, answer("The bow lost 10%.", "1", false)), "said the notes don't cover it");
  const unanswerable = { ...question, answerable: false };
  assert.equal(findMistake(unanswerable, answer("The notes don't say.", undefined, false)), null);
  assert.equal(findMistake(unanswerable, answer("The bow lost 10%.", "1")), "answered a question the notes don't cover");
});

test("the judge has to rule on every part, and its cost counts either way", async () => {
  const judge = (parts: object[]) =>
    judgeCitations(new Anthropic({
      apiKey: "fake", maxRetries: 0,
      fetch: async () => Response.json({
        id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-5", stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: JSON.stringify({ parts }) }], usage: { input_tokens: 1000, output_tokens: 100 },
      }),
    }), question, answer("The bow lost 10%.", "1"));
  const verdict = { part: 1, reason: "r", verdict: "supported" };
  assert.deepEqual(await judge([verdict]), { verdicts: [verdict], cost: 0.003 }); // 1000 in at $2/M + 100 out at $10/M
  assert.deepEqual(await judge([]), { verdicts: null, cost: 0.003 });
});

test("the question file has two equal halves with five unanswerable questions each", async () => {
  const { questions } = await readQuestions();
  for (const half of ["tuning", "final"]) {
    const inHalf = questions.filter((q) => q.half === half);
    assert.deepEqual([inHalf.length, inHalf.filter((q) => !q.answerable).length], [30, 5]);
  }
  assert.ok(questions.every((q) => q.answerable === q.sources.length > 0));
  assert.equal(new Set(questions.map((q) => q.question)).size, questions.length);
});
