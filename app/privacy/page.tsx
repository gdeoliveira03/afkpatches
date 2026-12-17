import type { Metadata } from "next";
import { DAILY_QUESTIONS } from "../../src/allowance.ts";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What AFKPatches does with your questions, your IP address and your API key.",
};

export default function Privacy() {
  return (
    <>
      <section className="band">
        <h1>Privacy</h1>
        <p>There are no accounts, ads or cookies. Last changed December 17, 2026.</p>
      </section>
      <div className="brief prose">
        <section>
          <h2>When you ask a question</h2>
          <p>
            Answers are written by Claude, an AI made by Anthropic, which also sorts the patch notes. We send Anthropic your question,
            the game, the date you last played and parts of the patch notes. We don&apos;t send your IP address, and we don&apos;t save your question or the answer. Leave personal details out of
            your question.
          </p>
          <p>
            Anthropic says it <a href="https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data">deletes
            questions and answers within 30 days</a>, or keeps them longer if the law requires it or they break its rules. By default,
            it <a href="https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training">doesn&apos;t train its AI on them</a>.
          </p>
        </section>
        <section>
          <h2>Counting free questions</h2>
          <p>
            Everyone gets {DAILY_QUESTIONS} free questions a day. To count yours, we store a code made from your IP address and a secret
            key, not the address itself. The code changes every day, and old ones are deleted when someone asks the first question of a
            new day.
          </p>
        </section>
        <section>
          <h2>If you use your own API key</h2>
          <p>
            Your key stays in your browser until you close the tab. It&apos;s sent to our server with each question so we can pass it to
            Anthropic. We don&apos;t save or log it, and we don&apos;t count those questions.
          </p>
        </section>
        <section>
          <h2>Counting visits</h2>
          <p>
            Vercel Web Analytics counts visits for us. For each page you open, it records the page, the site you came from, your rough
            location (country, region and city), and your browser and device. It doesn&apos;t use cookies. It tells visitors apart with a
            code that resets every day. <a href="https://vercel.com/docs/analytics/privacy-policy">Read how Vercel handles this data</a>.
          </p>
        </section>
        <section>
          <h2>Who runs the servers</h2>
          <p>
            Vercel hosts this site, and Neon hosts the database. Like most web hosts, Vercel handles your IP address and the address of
            each page you open, which can include the date you last played. See
            {" "}<a href="https://vercel.com/legal/privacy-notice">Vercel&apos;s privacy notice</a> and
            {" "}<a href="https://neon.com/privacy-policy">Neon&apos;s privacy notice</a>.
          </p>
        </section>
        <section>
          <h2>Questions about this page</h2>
          <p>
            <a href="https://github.com/gdeoliveira03/afkpatches/issues">Open an issue on GitHub</a>. Issues are public. You can also read
            the code there to check all of this.
          </p>
        </section>
      </div>
    </>
  );
}
