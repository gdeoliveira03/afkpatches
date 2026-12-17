// What every Claude call here shares: the model, what it costs, and how a paid run stops.

import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

export const MODEL = "claude-haiku-5-5";
export const EFFORTS = ["low", "medium", "high"] as const;
export type Effort = (typeof EFFORTS)[number];

// Dollars per million tokens, for prompts up to 100,000 tokens. Longer ones cost 5 times more,
// so nothing here may send one.
export const PRICES = { input: 0.1, output: 0.5 };

/** What a response cost in dollars. Pass `prices` for a model other than MODEL. */
export function costOf(usage: Anthropic.Usage, prices = PRICES): number {
  // Saving a prompt for reuse costs a quarter more than reading it once. Reusing it costs a tenth.
  const input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1;
  return (input * prices.input + usage.output_tokens * prices.output) / 1e6;
}

/**
 * Runs a paid task on many items, a few at a time, and starts no more once `maxCost` dollars are
 * spent. `task` returns what it cost. If it throws, the run stops.
 */
export async function runWithinBudget<T>(
  items: T[],
  task: (item: T) => Promise<number>,
  { maxCost, concurrency = 5 }: { maxCost: number; concurrency?: number },
): Promise<{ cost: number; skipped: number }> {
  const queue = [...items];
  let cost = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped && cost < maxCost) {
      const item = queue.shift();
      if (item === undefined) return;
      try {
        // Not `cost += await ...`, which would miss what other workers add during the wait.
        const spent = await task(item);
        cost += spent;
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  // Let requests already under way finish and get saved before reporting a failure.
  const workers = await Promise.allSettled(Array.from({ length: concurrency }, worker));
  const failure = workers.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
  return { cost, skipped: queue.length };
}

/**
 * True if only this request failed, so the next one may work. A bad key, no credit or a rejected
 * request would fail every time.
 */
export const isOneOff = (error: unknown): error is InstanceType<typeof Anthropic.APIError> =>
  error instanceof Anthropic.APIError &&
  (error.status === undefined || error.status >= 500 || [408, 409, 429].includes(error.status));

/** What to tell the person running a script when the whole run had to stop. */
export function explainFailure(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return "Claude didn't accept the API key. Check ANTHROPIC_API_KEY in .env.";
  if (error instanceof Anthropic.APIError) return `Claude's API stopped the run: ${error.message}`;
  if (error instanceof Anthropic.AnthropicError) return "No Claude API key found. Put ANTHROPIC_API_KEY in .env.";
  throw error;
}

/** A structured reply, or null if it was cut off, refused or garbled. */
export function readReply<T>({ stop_reason, content }: Anthropic.Message, schema: z.ZodType<T>): T | null {
  if (stop_reason !== "end_turn") return null;
  try {
    return schema.parse(JSON.parse(content.map((block) => (block.type === "text" ? block.text : "")).join("")));
  } catch {
    return null;
  }
}
