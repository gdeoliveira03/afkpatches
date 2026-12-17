import Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ask, type Question } from "../../src/agent.ts";
import { DAILY_QUESTIONS, startQuestion, visitorId } from "../../src/allowance.ts";
import type { Answer } from "../../src/claim-check.ts";
import { getDb, getGames } from "../data.ts";
import { MAX_QUESTION, type AskEvent, type ShownAnswer } from "./events.ts";

/** Seconds. Most answers take about 10. */
export const maxDuration = 300;

const Body = z.object({
  appid: z.number(),
  question: z.string().trim().min(1).max(MAX_QUESTION),
  since: z.iso.date().optional(),
  /** The visitor's own. It's used for this question and never stored or logged. */
  apiKey: z.string().regex(/^sk-ant-[\w-]+$/).optional(),
});

export async function POST(request: NextRequest): Promise<Response> {
  // Another site can't send JSON here from a visitor's browser, so it can't use up their questions.
  if (request.headers.get("content-type") !== "application/json") return refuse(415, { text: "Send JSON." });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const badKey = body.error.issues.some((issue) => issue.path[0] === "apiKey");
    return badKey
      ? refuse(400, { text: "Enter an Anthropic API key. They start with sk-ant-.", needsKey: true })
      : refuse(400, { text: `Enter a question of up to ${MAX_QUESTION} characters.` });
  }
  const { appid, question, since, apiKey } = body.data;
  const game = (await getGames()).find((game) => game.appid === appid);
  if (!game) return refuse(404, { text: "We don't have that game." });
  const asked = { game, question, lastPlayed: since };

  if (apiKey) return answer(connect(apiKey), asked, { explain: explainOwnKey });

  const siteKey = process.env.ANTHROPIC_API_KEY;
  if (!siteKey) return refuse(503, { text: "Questions need your own Anthropic API key on this site.", needsKey: true });
  const allowance = await startQuestion(await getDb(), visitorId(ipOf(request), siteKey));
  if (allowance.refused === "visitor") {
    return refuse(429, { text: `You've asked ${DAILY_QUESTIONS} questions today. Come back tomorrow, or use your own API key.`, needsKey: true });
  }
  if (allowance.refused === "month") {
    return refuse(429, { text: "The site has spent this month's budget for free answers. They're back next month, or you can use your own API key.", needsKey: true });
  }
  return answer(connect(siteKey), asked, { ...allowance, explain: explainSiteKey });
}

/** One request normally takes a few seconds. */
const connect = (apiKey: string) => new Anthropic({ apiKey, timeout: 60_000 });

type Problem = { text: string; needsKey?: boolean };
type Options = {
  left?: number;
  finish?: (cost: number) => Promise<void>;
  explain: (error: unknown) => Problem;
};

/** Sends progress while the agent works, then the answer. It finishes even if the visitor leaves. */
function answer(client: Anthropic, asked: Question, { left, finish, explain }: Options): Response {
  let gone = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => {
        if (!gone) controller.enqueue(new TextEncoder().encode(line(event)));
      };
      let cost = 0;
      let outcome: AskEvent;
      try {
        const result = await ask(client, await getDb(), asked, {
          onProgress: (progress) => {
            cost = progress.cost;
            send({ type: "progress", text: progress.doing });
          },
        });
        cost = result.cost;
        outcome = result.answer
          ? { type: "answer", answer: toShown(result.answer), left: left ?? null }
          : { type: "problem", text: "Couldn't get an answer that holds up. Try asking it another way." };
      } catch (error) {
        outcome = { type: "problem", ...explain(error) };
      }
      await finish?.(cost).catch((error: unknown) => console.error("Couldn't record what a question cost:", error));
      send(outcome);
      if (!gone) controller.close();
    },
    cancel() {
      gone = true;
    },
  });
  return new Response(body, { headers });
}

const headers = { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" };
const line = (event: AskEvent) => `${JSON.stringify(event)}\n`;
const refuse = (status: number, problem: Problem) =>
  new Response(line({ type: "problem", ...problem }), { status, headers });

const toShown = ({ covered, claims, note }: Answer): ShownAnswer => ({
  covered,
  note,
  claims: claims.map(({ text, citations }) => ({
    text,
    sources: citations.map(({ title, url, postedAt, quote }) => ({ title, url, postedAt: postedAt.toISOString(), quote })),
  })),
});

/** Vercel sets this header itself, so a visitor can't fake it there. */
const ipOf = (request: NextRequest) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

const TRY_AGAIN: Problem = { text: "Couldn't get an answer. Try again in a minute." };

function explainSiteKey(error: unknown): Problem {
  console.error("A question failed:", error);
  return TRY_AGAIN;
}

/** Anthropic's replies about a visitor's key aren't logged. */
function explainOwnKey(error: unknown): Problem {
  if (error instanceof Anthropic.AuthenticationError) {
    return { text: "Anthropic didn't accept your API key. Check it and try again.", needsKey: true };
  }
  if (error instanceof Anthropic.RateLimitError) return { text: "Your API key has hit Anthropic's rate limit. Try again in a minute." };
  if (error instanceof Anthropic.BadRequestError || error instanceof Anthropic.PermissionDeniedError) {
    return { text: "Anthropic turned the question down for your API key. Check that its account has credit.", needsKey: true };
  }
  return error instanceof Anthropic.APIError ? TRY_AGAIN : explainSiteKey(error);
}
