// Reads a player's Steam library, to find out when they last played each game.
// Needs STEAM_API_KEY. Error messages never include the request URL, because it holds the key.

const API = "https://api.steampowered.com";

export type OwnedGame = { appid: number; name: string; lastPlayed: Date | null; minutesPlayed: number };

/** Accepts a SteamID64 or either kind of profile link. */
export async function resolveSteamId(profile: string, key: string, doFetch = fetch): Promise<string> {
  const id = profile.match(/^(?:https?:\/\/steamcommunity\.com\/profiles\/)?(\d{17})\/?$/)?.[1];
  if (id) return id;

  const customName = profile.match(/^https?:\/\/steamcommunity\.com\/id\/([^/?#]+)\/?$/)?.[1];
  if (!customName) throw new Error(`Not a Steam profile link or 17-digit Steam ID: ${profile}`);
  const body = await get<{ response: { steamid?: string } }>(
    "ISteamUser/ResolveVanityURL/v1", { key, vanityurl: customName }, doFetch);
  if (!body.response.steamid) throw new Error(`Steam found no profile called "${customName}"`);
  return body.response.steamid;
}

/** The player's games, most recently played first. Null means Steam is hiding the library. */
export async function fetchLibrary(steamId: string, key: string, doFetch = fetch): Promise<OwnedGame[] | null> {
  type Game = { appid: number; name?: string; rtime_last_played?: number; playtime_forever?: number };
  const body = await get<{ response: { games?: Game[] } }>(
    "IPlayerService/GetOwnedGames/v1",
    { key, steamid: steamId, include_appinfo: "true", include_played_free_games: "true" },
    doFetch,
  );
  if (!body.response.games) return null;
  return body.response.games
    .map((game) => ({
      appid: game.appid,
      name: game.name ?? `App ${game.appid}`,
      // 0 or a missing field both mean there's no date to use.
      lastPlayed: game.rtime_last_played ? new Date(game.rtime_last_played * 1000) : null,
      minutesPlayed: game.playtime_forever ?? 0,
    }))
    .sort((a, b) => (b.lastPlayed?.getTime() ?? 0) - (a.lastPlayed?.getTime() ?? 0));
}

async function get<T>(method: string, params: Record<string, string>, doFetch: typeof fetch): Promise<T> {
  const url = new URL(`${API}/${method}/`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  let response: Response;
  try {
    response = await doFetch(url, { signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error("Couldn't reach Steam. Check your connection and try again.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error("Steam rejected the API key. Check STEAM_API_KEY in .env.");
  }
  if (!response.ok) throw new Error(`Steam answered with HTTP ${response.status}. Try again in a minute.`);
  return (await response.json()) as T;
}
