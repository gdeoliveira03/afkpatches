// Uses DATABASE_URL (Neon, Docker, any Postgres) when set. Otherwise runs PGlite, a real
// Postgres stored in .data/, so a new contributor needs no database setup.

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import type { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import type { Post } from "./steam.ts";

export type Game = { appid: number; name: string };

export type Db = {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS games (
    appid integer PRIMARY KEY,
    name text NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    gid text PRIMARY KEY,
    appid integer NOT NULL REFERENCES games (appid),
    title text NOT NULL,
    url text NOT NULL,
    contents text NOT NULL,
    posted_at timestamptz NOT NULL,
    steam_patch_tag boolean NOT NULL,
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    changed_at timestamptz NOT NULL DEFAULT now()
  )`,
  // What the classifier said about each post. post_changed_at and prompt_version show when a
  // post was edited or the prompt changed since, so it needs reading again.
  `CREATE TABLE IF NOT EXISTS post_reads (
    gid text PRIMARY KEY REFERENCES posts (gid),
    is_patch boolean NOT NULL,
    reason text NOT NULL,
    changes jsonb NOT NULL,
    model text NOT NULL,
    prompt_version integer NOT NULL,
    post_changed_at timestamptz NOT NULL,
    read_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Patches cut into short pieces for searching. See passages.ts.
  `CREATE TABLE IF NOT EXISTS passages (
    gid text REFERENCES posts (gid),
    position integer,
    contents text NOT NULL,
    post_changed_at timestamptz NOT NULL,
    PRIMARY KEY (gid, position)
  )`,
  // What questions on the site have cost, and how many each visitor asked today. See allowance.ts.
  `CREATE TABLE IF NOT EXISTS spending (
    month text PRIMARY KEY,
    dollars numeric NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS visitor_questions (
    day date,
    visitor text,
    asked integer NOT NULL,
    PRIMARY KEY (day, visitor)
  )`,
  `CREATE INDEX IF NOT EXISTS posts_by_game_and_date ON posts (appid, posted_at DESC)`,
];

export async function openDb(target = process.env.DATABASE_URL ?? ".data/pglite"): Promise<Db> {
  const db = /^postgres(ql)?:/.test(target) ? openServer(target) : await openLocal(target);
  for (const statement of SCHEMA) await db.query(statement);
  return db;
}

function openServer(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString });
  // Neon closes idle connections. Without this, that would crash the whole process; the pool
  // opens a new connection when it needs one.
  pool.on("error", (error) => console.warn(`Idle database connection closed: ${error.message}`));
  return {
    query: async <T>(sql: string, params?: unknown[]) => (await pool.query(sql, params)).rows as T[],
    close: () => pool.end(),
  };
}

async function openLocal(path: string): Promise<Db> {
  // Only loaded when used, because it's big and servers with their own Postgres don't need it.
  const { PGlite } = await import("@electric-sql/pglite");
  if (path.startsWith("memory://")) return wrapLocal(await PGlite.create(path));
  await mkdir(path, { recursive: true });
  const unlock = lock(`${path}.lock`);
  try {
    return wrapLocal(await PGlite.create(path), unlock);
  } catch (error) {
    unlock();
    throw error;
  }
}

function wrapLocal(lite: PGlite, onClose = () => {}): Db {
  return {
    query: async <T>(sql: string, params?: unknown[]) => (await lite.query<T>(sql, params)).rows,
    close: () => lite.close().finally(onClose),
  };
}

/**
 * PGlite doesn't stop two processes from opening the same files, and then one of them silently
 * loses what it wrote. The lock file holds the owner's process ID, so one left behind by a
 * crash or Ctrl+C is ignored.
 */
function lock(file: string): () => void {
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const owner = Number(readFileSync(file, "utf8"));
    if (isRunning(owner)) {
      throw new Error(`The local database is in use by process ${owner}. Stop the web page or the other command, then try again. If neither is running, delete ${file}.`);
    }
    writeFileSync(file, String(process.pid));
  }
  return () => rmSync(file, { force: true });
}

function isRunning(pid: number): boolean {
  try {
    return pid > 0 && process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export async function saveGame(db: Db, game: Game): Promise<void> {
  await db.query(
    `INSERT INTO games (appid, name) VALUES ($1, $2)
     ON CONFLICT (appid) DO UPDATE SET name = excluded.name`,
    [game.appid, game.name],
  );
}

/** Adds new posts and updates edited ones. Unchanged posts aren't touched, so reruns are safe. */
export async function savePosts(db: Db, posts: Post[]): Promise<{ added: number; edited: number }> {
  const totals = { added: 0, edited: 0 };
  const batchSize = 200;
  for (let i = 0; i < posts.length; i += batchSize) {
    const rows = posts.slice(i, i + batchSize).map((post) => ({
      gid: post.gid,
      appid: post.appid,
      title: post.title,
      url: post.url,
      contents: post.contents,
      posted_at: post.postedAt.toISOString(),
      steam_patch_tag: post.steamPatchTag,
    }));
    const saved = await db.query<{ added: boolean }>(
      `INSERT INTO posts (gid, appid, title, url, contents, posted_at, steam_patch_tag)
       SELECT gid, appid, title, url, contents, posted_at, steam_patch_tag
       FROM jsonb_to_recordset($1::jsonb) AS r (
         gid text, appid integer, title text, url text, contents text,
         posted_at timestamptz, steam_patch_tag boolean
       )
       ON CONFLICT (gid) DO UPDATE SET
         title = excluded.title, url = excluded.url, contents = excluded.contents,
         posted_at = excluded.posted_at, steam_patch_tag = excluded.steam_patch_tag,
         changed_at = now()
       WHERE (posts.title, posts.url, posts.contents, posts.posted_at, posts.steam_patch_tag)
         IS DISTINCT FROM
         (excluded.title, excluded.url, excluded.contents, excluded.posted_at, excluded.steam_patch_tag)
       RETURNING xmax = 0 AS added`,
      [JSON.stringify(rows)],
    );
    for (const row of saved) row.added ? totals.added++ : totals.edited++;
  }
  return totals;
}
