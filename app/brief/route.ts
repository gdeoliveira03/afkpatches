import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getGames } from "../data.ts";

/** Where the form goes. It sends people to the game's own page, which has a link worth sharing. */
export async function GET({ nextUrl }: NextRequest) {
  const game = (await getGames()).find((game) => game.slug === nextUrl.searchParams.get("game"));
  if (!game) redirect("/");
  const since = nextUrl.searchParams.get("since");
  redirect(`/games/${encodeURIComponent(game.slug)}${since ? `?since=${encodeURIComponent(since)}` : ""}`);
}
