"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { MAX_QUESTION, type AskEvent } from "../../ask/events.ts";
import { Source } from "./source.tsx";

type Props = {
  game: { appid: number; name: string };
  /** The day the visitor last played, if they gave one. */
  since?: string | undefined;
};
type Reply = AskEvent & { question: string };

const KEY_STORE = "anthropic-api-key";

export function Ask({ game, since }: Props) {
  const [reply, setReply] = useState<Reply | null>(null);
  const keyField = useRef<HTMLInputElement>(null);
  const keyDetails = useRef<HTMLDetailsElement>(null);
  const working = reply?.type === "progress";

  // Kept for this tab only, so it's still there on the next game's page.
  useEffect(() => {
    keyField.current!.value = sessionStorage.getItem(KEY_STORE) ?? "";
  }, []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) return;
    const question = String(new FormData(event.currentTarget).get("question")).trim();
    const apiKey = keyField.current!.value.trim() || undefined;
    if (!question) return;
    const show = (next: AskEvent) => {
      setReply({ ...next, question });
      if (next.type === "problem" && next.needsKey) keyDetails.current!.open = true;
    };
    show({ type: "progress", text: "Starting" });
    try {
      for await (const next of askQuestion({ appid: game.appid, question, since, apiKey })) show(next);
    } catch {
      show({ type: "problem", text: "The answer didn't come through. Check your connection and try again." });
    }
  }

  return (
    <section className="ask">
      <h2>Ask about {game.name}</h2>
      <form onSubmit={submit}>
        <label htmlFor="question">What do you want to know? Answers come only from its official Steam posts.</label>
        <div className="ask-row">
          <input id="question" name="question" maxLength={MAX_QUESTION} required autoComplete="off" />
          <button type="submit" aria-disabled={working}>{working ? "Asking" : "Ask"}</button>
        </div>
        <p className="ask-privacy">Your question goes to Anthropic, whose AI writes the answer. <Link href="/privacy">Read the privacy page</Link>.</p>
        <details ref={keyDetails} className="own-key">
          <summary>Use your own API key</summary>
          <label htmlFor="api-key">Anthropic API key</label>
          <input
            id="api-key"
            ref={keyField}
            type="password"
            placeholder="sk-ant-..."
            autoComplete="off"
            aria-describedby="api-key-hint"
            onChange={(event) => sessionStorage.setItem(KEY_STORE, event.target.value.trim())}
          />
          <p id="api-key-hint">
            Questions then have no daily limit, and Anthropic bills you, usually less than a cent each. The key stays in this tab
            and is sent with each question. We don&apos;t store it. <a href="https://platform.claude.com/settings/keys">Get a key from Anthropic</a>.
          </p>
        </details>
      </form>
      <div aria-live="polite">
        {reply && <ReplyView reply={reply} />}
      </div>
    </section>
  );
}

function ReplyView({ reply }: { reply: Reply }) {
  if (reply.type === "progress") return <p className="ask-progress">{reply.text}&hellip;</p>;
  if (reply.type === "problem") return <p className="warning ask-problem">{reply.text}</p>;
  const { question, left, answer: { covered, claims, note } } = reply;
  return (
    <div className="answer">
      <h3>{question}</h3>
      {!covered && <p>{claims.length > 0 ? "The patch notes don't answer this. The closest they come:" : "The patch notes don't answer this."}</p>}
      {claims.length > 0 && (
        <ul className="highlights">
          {claims.map(({ text, sources }, i) => (
            <li key={i}>
              <p>{text}</p>
              {sources.map((source) => <Source key={source.url} {...source} postedAt={new Date(source.postedAt)} />)}
            </li>
          ))}
        </ul>
      )}
      {note && <p>{note}</p>}
      <p className="count">
        AI wrote this answer, so check the linked posts.
        {" "}{allowanceNote(left)}
      </p>
    </div>
  );
}

function allowanceNote(left: number | null): string {
  if (left === null) return "It used your own API key.";
  return left === 0 ? "That was your last free question today." : `Free questions left today: ${left}.`;
}

/** Yields each thing the server says. Throws if it stops before the answer. */
async function* askQuestion(body: object): AsyncGenerator<AskEvent> {
  const response = await fetch("/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let unread = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error("The server stopped before it answered.");
    const lines = (unread + value).split("\n");
    unread = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line) as AskEvent;
      yield event;
      if (event.type !== "progress") return;
    }
  }
}
