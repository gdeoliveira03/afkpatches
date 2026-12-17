// Reads a game's announcements from Steam's public news API. No API key needed.

const NEWS_URL = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/";
const FEED = "steam_community_announcements";

export type Post = {
  gid: string; // too big for a JS number, so it stays a string
  appid: number;
  title: string;
  url: string;
  contents: string;
  postedAt: Date;
  steamPatchTag: boolean; // Steam's own "patchnotes" tag, which misses real patches
};

export type PullResult = { posts: Post[]; expected: number };

export type PullOptions = {
  /** Leave out posts from before this. */
  since?: Date;
  pageSize?: number;
  delayMs?: number;
  retryMs?: number;
  fetch?: typeof fetch;
};

type NewsItem = {
  gid: string;
  title: string;
  url: string;
  contents: string;
  date: number;
  tags?: string[];
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A game's announcements, newest first, plus how many Steam says exist in all. */
export async function fetchPosts(appid: number, options: PullOptions = {}): Promise<PullResult> {
  const { since, pageSize = 200, delayMs = 300, retryMs = 1000, fetch: doFetch = fetch } = options;
  const posts = new Map<string, Post>();
  let expected = 0;
  let endDate: number | undefined;

  for (let page = 0; ; page++) {
    if (page > 0) await sleep(delayMs);
    const news = await fetchPage(appid, pageSize, endDate, doFetch, retryMs);
    if (page === 0) expected = news.count;

    const sizeBefore = posts.size;
    for (const item of news.items) posts.set(item.gid, toPost(appid, item));

    const oldest = news.items.at(-1);
    if (!oldest || news.items.length < pageSize) break;
    if (since && oldest.date * 1000 < since.getTime()) break;

    // The next page starts at the oldest date seen, so posts sharing that second aren't
    // skipped. The Map drops the overlap. Step back a second only if nothing was new.
    endDate = posts.size > sizeBefore ? oldest.date : oldest.date - 1;
  }

  return { posts: [...posts.values()].filter((post) => !since || post.postedAt >= since), expected };
}

async function fetchPage(
  appid: number,
  count: number,
  endDate: number | undefined,
  doFetch: typeof fetch,
  retryMs: number,
): Promise<{ items: NewsItem[]; count: number }> {
  const url = new URL(NEWS_URL);
  url.searchParams.set("appid", String(appid));
  url.searchParams.set("count", String(count));
  url.searchParams.set("maxlength", "0"); // 0 = full text
  url.searchParams.set("feeds", FEED);
  if (endDate !== undefined) url.searchParams.set("enddate", String(endDate));

  const response = await fetchWithRetry(url, doFetch, retryMs);
  const body = (await response.json()) as { appnews?: { newsitems?: NewsItem[]; count?: number } };
  const items = body.appnews?.newsitems;
  if (!items) throw new Error(`Steam returned no news list for app ${appid}`);
  return { items, count: body.appnews?.count ?? items.length };
}

/** Retries network errors, rate limits and server errors. Other 4xx responses fail at once. */
async function fetchWithRetry(url: URL, doFetch: typeof fetch, retryMs: number): Promise<Response> {
  const attempts = 4;
  let failure = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await doFetch(url, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) return response;
      failure = `HTTP ${response.status}`;
      if (response.status !== 429 && response.status < 500) break;
    } catch (error) {
      failure = String(error);
    }
    if (attempt < attempts) await sleep(retryMs * 2 ** (attempt - 1));
  }
  throw new Error(`Steam request failed (${failure}): ${url}`);
}

function toPost(appid: number, item: NewsItem): Post {
  return {
    gid: item.gid,
    appid,
    title: clean(item.title),
    url: item.url,
    contents: clean(item.contents),
    postedAt: new Date(item.date * 1000),
    steamPatchTag: item.tags?.includes("patchnotes") ?? false,
  };
}

/** Postgres text can't hold NUL characters. */
const clean = (text: string) => text.replaceAll("\0", "");
