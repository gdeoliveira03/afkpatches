import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBrief, type Brief, type OutsideNotes } from "../../../src/brief.ts";
import type { Coverage } from "../../../src/coverage.ts";
import { getDb, getGames } from "../../data.ts";
import { isoDay, longDate, monthsAgo, shortDate } from "../../dates.ts";
import { Picker } from "../../picker.tsx";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ since?: string | string[] }>;
};

const PRESETS = [[3, "3 months"], [6, "6 months"], [12, "1 year"], [24, "2 years"]] as const;

async function findGame({ params }: Props) {
  const { slug } = await params; // Next.js leaves this URL-encoded.
  return (await getGames()).find((game) => encodeURIComponent(game.slug) === slug) ?? notFound();
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { name } = await findGame(props);
  return { title: `What changed in ${name}`, description: `The biggest changes in ${name} since you last played, each linked to its official post.` };
}

export default async function GamePage(props: Props) {
  const game = await findGame(props);
  const { since: asked } = await props.searchParams;
  const since = typeof asked === "string" && asked !== "" ? asked : null;

  let brief: Brief;
  try {
    brief = (await getBrief(await getDb(), game.appid, since ?? monthsAgo(12)))!;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return (
      <section className="band">
        <h1>What changed in {game.name}</h1>
        <Picker game={game.slug} error="Enter a date that isn't in the future." />
        <Presets slug={game.slug} />
      </section>
    );
  }

  const start = new Date(brief.since);
  const changes = brief.patches.reduce((sum, patch) => sum + patch.changes.length, 0);
  return (
    <>
      <section className="band">
        <h1>What changed in {game.name} {since ? `since ${longDate(start)}` : "in the last year"}</h1>
        <Picker game={game.slug} since={since ?? ""} />
        <Presets slug={game.slug} current={since} />
        <TimeAway start={start} brief={brief} label={since ? "You last played" : "A year ago"} />
      </section>

      <div className="brief">
        <Warnings brief={brief} />
        {brief.patches.length === 0 ? (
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
                    <p className="source">
                      <a href={source.url}>{source.title}</a>, {shortDate(source.postedAt)}
                    </p>
                    <details>
                      <summary>Original words</summary>
                      <blockquote>{quote}</blockquote>
                    </details>
                  </li>
                ))}
              </ol>
            </section>
            <section>
              <h2>Every update</h2>
              <p className="count">
                {count(brief.patches.length, "update")} with {count(changes, "change")}, newest first
              </p>
              {brief.patches.map((patch) => (
                <details key={patch.url} className="update">
                  <summary>
                    <span>{patch.title}</span>
                    <span>{shortDate(patch.postedAt)}, {count(patch.changes.length, "change")}</span>
                  </summary>
                  <ul>
                    {patch.changes.map((change, i) => <li key={i}>{change.summary}</li>)}
                  </ul>
                  <a href={patch.url}>Read &ldquo;{patch.title}&rdquo; on Steam</a>
                </details>
              ))}
            </section>
          </>
        )}
      </div>
    </>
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
        {brief.patches.map((patch) => (
          <i key={patch.url} style={{ left: `${((patch.postedAt.getTime() - start.getTime()) / length) * 100}%` }} />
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
