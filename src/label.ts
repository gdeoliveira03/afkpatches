// npm run label: opens a local page for labeling posts as "patch" or "not patch".
// Every click is saved to evals/patch-labels.json right away.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { bbcodeToHtml } from "./bbcode.ts";
import { openDb } from "./db.ts";
import { LABELS, readLabelSet, writeLabelSet, type Label } from "./label-set.ts";

const PORT = Number(process.env.PORT ?? 4321);

const set = await readLabelSet();
if (!set) fail('No posts picked yet. Run "npm run label:pick" first.');

// Read every post up front and close the database, so "npm run pull" can run meanwhile.
const db = await openDb();
const texts = new Map<string, { contents: string; date: string }>();
try {
  const rows = await db.query<{ gid: string; contents: string; date: string }>(
    `SELECT gid, contents, to_char(posted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date
     FROM posts WHERE gid = ANY($1)`,
    [set.posts.map((post) => post.gid)],
  );
  for (const row of rows) texts.set(row.gid, row);
} finally {
  await db.close();
}
const missing = set.posts.filter((post) => !texts.has(post.gid)).length;
if (missing > 0) fail(`${missing} of the picked posts aren't in your database. Run "npm run pull" first.`);

const page = await readFile(new URL("label.html", import.meta.url));
let saving: Promise<void> = Promise.resolve();

const server = createServer(async (request, response) => {
  const send = (status: number, type: string, body: string | Buffer) =>
    response.writeHead(status, { "content-type": type, "cache-control": "no-store" }).end(body);
  try {
    if (request.method === "GET" && request.url === "/") return send(200, "text/html; charset=utf-8", page);

    if (request.method === "GET" && request.url === "/posts") {
      // The keyword guess stays out on purpose, so it can't sway the person labeling.
      const posts = set.posts.map(({ gid, game, title, url, label }) => ({
        gid, game, title, url, label,
        date: texts.get(gid)!.date,
        html: bbcodeToHtml(texts.get(gid)!.contents),
      }));
      return send(200, "application/json", JSON.stringify(posts));
    }

    if (request.method === "POST" && request.url === "/label") {
      // Other websites can't send JSON here without a permission this server never gives.
      if (request.headers["content-type"] !== "application/json") return send(415, "text/plain", "Send JSON");
      let body = "";
      for await (const chunk of request) body += chunk;
      const { gid, label } = JSON.parse(body) as { gid: string; label: Label };
      const post = set.posts.find((post) => post.gid === gid);
      if (!post || !LABELS.includes(label)) return send(400, "text/plain", "Unknown post or label");
      const previous = { label: post.label, labeledBy: post.labeledBy };
      Object.assign(post, { label, labeledBy: "human" });
      const save = saving.then(() => writeLabelSet(set));
      saving = save.catch(() => {}); // one failed save mustn't block the next
      try {
        await save;
      } catch (error) {
        Object.assign(post, previous);
        throw error;
      }
      return send(200, "application/json", "{}");
    }

    send(404, "text/plain", "Not found");
  } catch (error) {
    console.error(error);
    send(500, "text/plain", error instanceof Error ? error.message : String(error));
  }
});

server.on("error", (error: NodeJS.ErrnoException) =>
  fail(error.code === "EADDRINUSE"
    ? `Port ${PORT} is busy. The labeling page may already be open at http://localhost:${PORT}`
    : error.message));
server.listen(PORT, "127.0.0.1", () => {
  const done = set.posts.filter((post) => post.label).length;
  console.log(`${done} of ${set.posts.length} labeled. Open http://localhost:${PORT}`);
  console.log("Press Ctrl+C here when you're done. Labels are saved as you go.");
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
