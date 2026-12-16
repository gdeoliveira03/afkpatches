// Turns Steam's post markup ([h2], [list], [b]...) into safe HTML for the labeling page.
// Everything is escaped first, so a post can't add its own HTML. Links become plain text,
// and images and videos become a short note. bbcodeToText gives the same post as plain text.

const SAME_NAME = "b|i|u|h1|h2|h3|h4|h5|p|table|tr|th|td|code";
const RENAMED: Record<string, string> = {
  list: "ul", olist: "ol", li: "li", "*": "li", quote: "blockquote", strike: "s",
};

export function bbcodeToHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    // Steam writes a literal bracket as \[ so hide those until the tags are done.
    .replaceAll("\\[", "\u0001")
    .replaceAll("\\]", "\u0002")
    .replace(/\[img\b[^\]]*\](?:[^\[]*\[\/img\])?/gi, '<span class="media">image</span> ')
    .replace(/\[(previewyoutube|video|youtube)\b[^\]]*\](?:[^\[]*\[\/\1\])?/gi, '<span class="media">video</span> ')
    .replace(/\[hr\]/gi, "<hr>")
    .replace(/\[\/(hr|img|previewyoutube|video|youtube)\]/gi, "")
    .replace(new RegExp(`\\[(/?)(${SAME_NAME})(?:[ =][^\\]]*)?\\]`, "gi"), (_, slash, tag) => `<${slash}${tag.toLowerCase()}>`)
    .replace(/\[(\/?)(list|olist|li|\*|quote|strike)(?:[ =][^\]]*)?\]/gi, (_, slash, tag) => `<${slash}${RENAMED[tag.toLowerCase()]}>`)
    .replace(/\[\/?(url|spoiler|expand|carousel|dynamiclink|noparse|c|color)(?:[ =][^\]]*)?\]/gi, "")
    // Blocks bring their own spacing, so drop the blank lines around them.
    .replace(/\s*\n\s*(?=<\/?(?:p|h\d|ul|ol|li|hr|blockquote)>)/g, "")
    .replace(/(<\/?(?:p|h\d|ul|ol|li|hr|blockquote)>)\s*\n\s*/g, "$1")
    .replaceAll("\u0001", "[")
    .replaceAll("\u0002", "]")
    .trim();
}

/** Plain text for the AI to read: one line per paragraph or bullet, no markup or media. */
export function bbcodeToText(text: string): string {
  return bbcodeToHtml(text)
    .replace(/<span class="media">\w+<\/span>/g, "")
    .replace(/<li>/g, "\n- ")
    .replace(/<\/t[hd]>/g, " | ")
    .replace(/<\/?(?:p|h\d|ul|ol|hr|blockquote|table|tr)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/^-\n+/gm, "- ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
