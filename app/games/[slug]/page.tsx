import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Brief, OutsideNotes } from "../../../src/brief.ts";
import type { Change } from "../../../src/classifier.ts";
import type { Coverage } from "../../../src/coverage.ts";
import type { ListedGame } from "../../../src/games.ts";
import { countChanges } from "../../../src/same-update.ts";
import { getGameBrief, getGames } from "../../data.ts";
import { isoDay, longDate, monthsAgo, shortDate } from "../../dates.ts";
import { Picker } from "../../picker.tsx";
import { Ask } from "./ask.tsx";
import { Source } from "./source.tsx";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ since?: string | string[] }>;
};

const PRESETS = [[3, "3 months"], [6, "6 months"], [12, "1 year"], [24, "2 years"]] as const;

async function load({ params, searchParams }: Props) {
  const { slug } = await params; // Next.js leaves this URL-encoded.
  const game = (await getGames()).find((game) => encodeURIComponent(game.slug) === slug) ?? notFound();
  const { since: asked } = await searchParams;
  const since = typeof asked === "string" && asked !== "" ? asked : null;
  return { game, since, brief: await getGameBrief(game.appid, since ?? defaultStart(game)) };
}

/** A year ago, or the newest update if it's older than that, so the page isn't empty. */
function defaultStart({ lastUpdate }: ListedGame): string {
  const yearAgo = monthsAgo(12);
  return lastUpdate && isoDay(lastUpdate) < yearAgo ? isoDay(lastUpdate) : yearAgo;
}

/** Titles use the words people search for: "patch notes", but only if the page has some. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { game, since, brief } = await load(props);
  const start = brief && new Date(brief.since);
  const lastNotes = brief?.coverage.lastPatchNotes;
  const hasNotes = start && lastNotes && lastNotes >= start;
  const topic = `${game.name} ${hasNotes ? "patch notes" : "updates"}`;
  return {
    title: since && start ? `${topic} since ${longDate(start)}` : `${topic}: what changed since you last played`,
    description: start && brief.updates.length > 0
      ? `The biggest changes in ${game.name} since ${longDate(start)}, from ${count(brief.updates.length, "update")}. Each links to its official Steam post.`
      : `See what changed in ${game.name} since you last played, with links to the official Steam posts.`,
    // Every date has its own address, so search engines are told to list only the one without a date.
    alternates: { canonical: `/games/${encodeURIComponent(game.slug)}` },
    robots: game.lastUpdate ? undefined : { index: false },
  };
}

export default async function GamePage(props: Props) {
  const { game, since, brief } = await load(props);
  if (!brief) {
    return (
      <section className="band">
        <h1>What changed in {game.name}</h1>
        <Picker game={game.slug} error="Enter a date that isn't in the future." />
        <Presets slug={game.slug} />
      </section>
    );
  }

  const start = new Date(brief.since);
  const [heading, startLabel] = since
    ? [`What changed in ${game.name} since ${longDate(start)}`, "You last played"]
    : brief.since === monthsAgo(12)
      ? [`What changed in ${game.name} in the last year`, "A year ago"]
      : [`What changed in the newest ${game.name} update`, "Newest update"];
  const changes = brief.updates.reduce((sum, update) => sum + countChanges(update), 0);
  return (
    <>
      <section className="band">
        <h1>{heading}</h1>
        <Picker game={game.slug} since={since ?? ""} />
        <Presets slug={game.slug} current={since} />
        <TimeAway start={start} brief={brief} label={startLabel} />
      </section>

      <div className="brief">
        <Warnings brief={brief} />
        {process.env.ANTHROPIC_API_KEY && (
          // A new date or game starts over, because the last answer was about the old one.
          <Ask key={`${game.slug} ${since}`} game={{ appid: game.appid, name: game.name }} since={since ?? undefined} />
        )}
        {brief.updates.length === 0 ? (
          <section className="empty">
            <h2>No changes found</h2>
            <p>None of {game.name}&apos;s Steam posts since {longDate(start)} list changes to the game.</p>
            {game.lastUpdate && (
              <p>
                The newest update we found is from <Link href={`/games/${game.slug}?since=${isoDay(game.lastUpdate)}`}>{longDate(game.lastUpdate)}</Link>.
              </p>
            )}
          </section>
        ) : (
          <>
            <section>
              <h2>Biggest changes</h2>
              <ol className="highlights">
                {brief.highlights.map(({ summary, quote, source }, i) => (
                  <li key={i}>
                    <p>{summary}</p>
                    <Source {...source} quote={quote} />
                  </li>
                ))}
              </ol>
            </section>
            <section>
              <h2>Every update</h2>
              <p className="count">
                {count(brief.updates.length, "update")} with {count(changes, "change")}, newest first
              </p>
              {brief.updates.map((update) => (
                <details key={update.url} className="update">
                  <summary>
                    <span>{update.title}</span>
                    <span>{shortDate(update.postedAt)}, {count(countChanges(update), "change")}</span>
                  </summary>
                  <ChangeList changes={update.changes} />
                  <a href={update.url}>Read &ldquo;{update.title}&rdquo; on Steam</a>
                  {update.others.map((post) => (
                    <div key={post.url} className="also">
                      <p>Also in <a href={post.url}>{post.title}</a>, {shortDate(post.postedAt)}</p>
                      <ChangeList changes={post.changes} />
                    </div>
                  ))}
                </details>
              ))}
            </section>
          </>
        )}
      </div>
    </>
  );
}

function ChangeList({ changes }: { changes: Change[] }) {
  return changes.length > 0 && (
    <ul>
      {changes.map((change, i) => <li key={i}>{change.summary}</li>)}
    </ul>
  );
}

const count = (total: number, word: string) => `${total} ${word}${total === 1 ? "" : "s"}`;

function Presets({ slug, current }: { slug: string; current?: string | null }) {
  return (
    <p className="presets">
      <span>Not sure? Try the last:</span>
      {PRESETS.map(([months, label]) => {
        const since = monthsAgo(months);
        return (
          <Link key={months} href={`/games/${slug}?since=${since}`} aria-current={since === current ? "true" : undefined}>
            {label}
          </Link>
        );
      })}
    </p>
  );
}

/** A line from the day they stopped to today, with a mark for each update. The list below has the same dates as text. */
function TimeAway({ start, brief, label }: { start: Date; brief: Brief; label: string }) {
  const length = Math.max(1, Date.now() - start.getTime());
  return (
    <div className="away" aria-hidden="true">
      <div className="away-line">
        {brief.updates.map((update) => (
          <i key={update.url} style={{ left: `${((update.postedAt.getTime() - start.getTime()) / length) * 100}%` }} />
        ))}
      </div>
      <span>{label}</span>
      <span>Today</span>
    </div>
  );
}

function Warnings({ brief: { coverage, outsideNotes, unsorted } }: { brief: Brief }) {
  return (
    <>
      {coverage.level === "announcements only" && <p className="warning">{coverageWarning(coverage)}</p>}
      {unsorted > 0 && (
        <p className="warning">
          We haven&apos;t sorted {count(unsorted, "post")} from this period yet, so some changes may be missing.
        </p>
      )}
      {outsideNotes.length > 0 && (
        <div className="warning">
          <p>The full notes for {outsideNotes.length === 1 ? "this update aren't" : "these updates aren't"} on Steam, so big changes may be missing below. Read them here:</p>
          <NotesLinks notes={outsideNotes.slice(0, 3)} />
          {outsideNotes.length > 3 && (
            <details>
              <summary>{outsideNotes.length - 3} older</summary>
              <NotesLinks notes={outsideNotes.slice(3)} />
            </details>
          )}
        </div>
      )}
    </>
  );
}

function NotesLinks({ notes }: { notes: OutsideNotes[] }) {
  return (
    <ul>
      {notes.map(({ title, notesUrl, postedAt }) => (
        <li key={notesUrl}>
          <a href={notesUrl}>{title}</a>, {shortDate(postedAt)}
        </li>
      ))}
    </ul>
  );
}

function coverageWarning({ name, lastPatchNotes }: Coverage): string {
  return lastPatchNotes
    ? `${name}'s last detailed patch notes on Steam are from ${longDate(lastPatchNotes)}. Fixes and balance changes after that may be missing.`
    : `We found no detailed patch notes in ${name}'s Steam posts, so fixes and balance changes may be missing.`;
}
