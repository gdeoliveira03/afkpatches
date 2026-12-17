// The three tools the agent can use. All of them only see one game's patches.
//
// search_patches and get_patch number every line of notes they return, so the model can point to
// the lines behind each claim. list_patches_since has no line numbers and can't be cited, because
// its summaries were written by AI.

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { bbcodeToText } from "./bbcode.ts";
import type { Change } from "./classifier.ts";
import type { Db } from "./db.ts";
import { searchPassages, type SourceWithId } from "./passages.ts";

/**
 * How many characters the tools return for one question before they stop. Notes full of names take
 * a token for about every 2 characters, and prompts over 100,000 tokens cost 5 times more.
 */
const MAX_TEXT = 120_000;
const MAX_LISTED = 40;

const Search = z.strictObject({ query: z.string(), since: z.iso.date().nullable(), until: z.iso.date().nullable() });
const ListSince = z.strictObject({ since: z.iso.date() });
const GetPatch = z.strictObject({ patch_id: z.string() });

export const TOOLS: Anthropic.Tool[] = [
  {
    name: "search_patches",
    description:
      "Finds the parts of this game's patch notes that best match some words, newest first. It matches words, not meaning, so use the names and terms the notes would use, and try other wordings if nothing fits. " +
      "since and until are YYYY-MM-DD, or null for no limit.",
    input_schema: toSchema(Search),
    strict: true,
  },
  {
    name: "list_patches_since",
    description:
      "Lists this game's patches from a day (YYYY-MM-DD) until now, newest first, with each one's ID and biggest changes. Use it for broad questions, to choose which patches to read. It can't be used as evidence.",
    input_schema: toSchema(ListSince),
    strict: true,
  },
  {
    name: "get_patch",
    description: "Returns one patch's full notes. patch_id comes from list_patches_since, or the heading of a search result.",
    input_schema: toSchema(GetPatch),
    strict: true,
  },
];

type ToolResult = { content: string; is_error?: boolean };
/** `piece` counts the pieces of notes returned so far. Two pieces can have the same line. */
export type Line = { patch: SourceWithId; text: string; piece: number };

export type PatchTools = {
  run(name: string, input: unknown): Promise<ToolResult>;
  /** Every line of notes returned so far, by its number. Only these can be cited. */
  shown: Map<number, Line>;
};

export function createPatchTools(db: Db, appid: number): PatchTools {
  const shown = new Map<number, Line>();
  const patchesById = new Map<string, SourceWithId>();
  let textLeft = MAX_TEXT;
  let piece = 0;

  /** The notes with a number in front of each line, under a heading that names the patch. */
  const notes = ({ gid, title, url, postedAt }: SourceWithId, text: string): string => {
    const patch = patchesById.get(gid) ?? { gid, title, url, postedAt };
    patchesById.set(gid, patch);
    piece++;
    const lines = text.split("\n").filter((line) => line.trim() !== "").map((line) => {
      const number = shown.size + 1;
      shown.set(number, { patch, text: line, piece });
      return `${number}: ${line}`;
    });
    return [`Patch ${gid} | ${isoDay(postedAt)} | ${title}`, ...lines].join("\n");
  };

  async function search({ query, since, until }: z.infer<typeof Search>): Promise<ToolResult> {
    const passages = await searchPassages(db, appid, query, { since, until });
    if (passages.length === 0) return { content: "No patch notes have those words." };
    // In order of relevance, an outdated patch can bury the one that replaced it.
    passages.sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime());
    return { content: passages.map((passage) => notes(passage, passage.contents)).join("\n\n") };
  }

  async function listSince({ since }: z.infer<typeof ListSince>): Promise<ToolResult> {
    const patches = await db.query<SourceWithId & { changes: Change[] }>(
      `SELECT p.gid, p.title, p.url, p.posted_at AS "postedAt", r.changes
       FROM posts p JOIN post_reads r USING (gid)
       WHERE p.appid = $1 AND r.is_patch AND p.posted_at >= $2::date
       ORDER BY p.posted_at DESC`,
      [appid, since],
    );
    if (patches.length === 0) return { content: `No patches since ${since}.` };
    const lines = patches.slice(0, MAX_LISTED).flatMap(({ gid, title, postedAt, changes }) => [
      `${gid} | ${isoDay(postedAt)} | ${title}`,
      ...changes.slice(0, 4).map((change) => `- ${change.summary}`),
    ]);
    if (patches.length > MAX_LISTED) lines.push(`${patches.length - MAX_LISTED} older patches aren't listed.`);
    lines.push("These are summaries, not evidence. Read a patch with get_patch before saying what it changed.");
    return { content: lines.join("\n") };
  }

  async function getPatch({ patch_id }: z.infer<typeof GetPatch>): Promise<ToolResult> {
    const [patch] = await db.query<SourceWithId & { contents: string }>(
      `SELECT p.gid, p.title, p.url, p.posted_at AS "postedAt", p.contents
       FROM posts p JOIN post_reads r USING (gid)
       WHERE p.gid = $1 AND p.appid = $2 AND r.is_patch`,
      [patch_id, appid],
    );
    return patch ? { content: notes(patch, bbcodeToText(patch.contents)) } : failed("No patch has that ID.");
  }

  async function call(name: string, input: unknown): Promise<ToolResult> {
    switch (name) {
      case "search_patches": return search(Search.parse(input));
      case "list_patches_since": return listSince(ListSince.parse(input));
      case "get_patch": return getPatch(GetPatch.parse(input));
      default: return failed(`There is no tool called ${name}.`);
    }
  }

  return {
    shown,
    async run(name, input) {
      if (textLeft <= 0) return failed("You have read as much as you can. Answer from what you have.");
      try {
        const result = await call(name, input);
        textLeft -= result.content.length;
        return result;
      } catch (error) {
        // The model can fix a bad request if it's told what was wrong.
        if (error instanceof z.ZodError) return failed(z.prettifyError(error));
        throw error;
      }
    },
  };
}

/** For the person waiting. The model's input may not be valid, so this can't rely on it. */
export function describeCall({ name, input }: Pick<Anthropic.ToolUseBlock, "name" | "input">): string {
  const search = Search.safeParse(input);
  if (name === "search_patches" && search.success) return `Searching for "${search.data.query}"`;
  return name === "list_patches_since" ? "Listing the updates" : "Reading the patch notes";
}

const failed = (message: string): ToolResult => ({ content: message, is_error: true });

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function toSchema(input: z.ZodType): Anthropic.Tool.InputSchema {
  const { $schema, ...schema } = z.toJSONSchema(input, {
    // Zod adds a long pattern to dates that the API may not accept. `format` already says it's a date.
    override: ({ jsonSchema }) => {
      delete jsonSchema.pattern;
    },
  });
  return schema as Anthropic.Tool.InputSchema;
}
