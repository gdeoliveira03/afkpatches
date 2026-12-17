import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { getGames } from "./data.ts";
import { siteUrl } from "./site.ts";

/** Home and one page per game. Games with no updates are left out, because their page is empty. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection(); // Read the database on each visit, not once when the site is built.
  const games = (await getGames()).flatMap(({ slug, lastUpdate }) => (lastUpdate ? [{ slug, lastUpdate }] : []));
  return [
    { url: new URL("/", siteUrl).href },
    ...games.map(({ slug, lastUpdate }) => ({ url: new URL(`/games/${slug}`, siteUrl).href, lastModified: lastUpdate })),
  ];
}
