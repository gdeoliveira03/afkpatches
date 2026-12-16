// Finds links to patch notes kept outside Steam. Dota 2, for example, posts only bug fixes on
// Steam for its big updates and links to dota2.com for the rest. A brief has to say so, or it
// would look complete while missing the biggest changes.

const LINK = /\[url="?([^\]"]+)"?[^\]]*\](.*?)\[\/url\]/gis;

/** The link to a post's full notes outside Steam, or null if it has none. */
export function findOutsideNotes(contents: string): string | null {
  const found: { url: string; full: boolean }[] = [];
  for (const link of contents.matchAll(LINK)) {
    const url = outsideUrl(link[1]!);
    if (!url) continue;
    const text = withoutTags(link[2]!);
    // Either the link says "patch notes", or it says "here" at the end of a sentence about notes.
    const lead = withoutTags(contents.slice(Math.max(0, link.index - 120), link.index)).match(/[^.!?\n]*$/)![0];
    const about = /\b(patch|release|update) notes\b|\bchangelog\b/i.test(text)
      ? text
      : /\bnotes\b/i.test(lead) && /^\s*here\b/i.test(text) ? lead : null;
    if (about !== null) found.push({ url, full: /\bfull\b/i.test(about) });
  }
  // Posts sometimes link an older patch's notes too, so "full patch notes" wins.
  return (found.find((link) => link.full) ?? found[0])?.url ?? null;
}

const withoutTags = (text: string) => text.replace(/\[[^\]]*\]/g, "");

function outsideUrl(text: string): string | null {
  const url = URL.parse(text.trim());
  if (!url || !/^https?:$/.test(url.protocol)) return null;
  return /(^|\.)(steamcommunity|steampowered)\.com$/.test(url.hostname) ? null : url.href;
}
