import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { getGames } from "./data.ts";
import { shortDate } from "./dates.ts";
import { Picker } from "./picker.tsx";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  await connection(); // Read the database on each visit, not once when the site is built.
  const games = await getGames();
  return (
    <>
      <section className="band">
        <h1>What changed while you were away?</h1>
        <p>Pick a game and roughly when you last played. You get the biggest changes since, each linked to its official post.</p>
        <Picker />
      </section>
      <section className="games">
        <h2>Games</h2>
        <ul>
          {games.map(({ slug, name, lastUpdate }) => (
            <li key={slug}>
              <Link href={`/games/${slug}`}>{name}</Link>
              <span>{lastUpdate ? `Updated ${shortDate(lastUpdate)}` : "No updates found"}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
