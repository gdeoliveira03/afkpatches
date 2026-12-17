// The nightly update on AWS Lambda. infra/main.tf sets it up.

import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";
import Anthropic from "@anthropic-ai/sdk";
import games from "../games.json" with { type: "json" };
import { openDb } from "./db.ts";
import { USUAL_LIMIT, updateGames } from "./updater.ts";

/** Throws if anything went wrong, so AWS counts the run as failed and the alarm can see it. */
export async function handler(): Promise<void> {
  const [databaseUrl, apiKey] = await readSecrets(["/afkpatches/database-url", "/afkpatches/anthropic-api-key"]);
  const db = await openDb(databaseUrl);
  try {
    const problems = await updateGames(db, new Anthropic({ apiKey }), games, { maxCost: USUAL_LIMIT });
    if (problems.length > 0) throw new Error(problems.join("\n"));
  } finally {
    await db.close();
  }
}

async function readSecrets(names: string[]): Promise<string[]> {
  const { Parameters = [] } = await new SSMClient().send(new GetParametersCommand({ Names: names, WithDecryption: true }));
  return names.map((name) => {
    const value = Parameters.find((parameter) => parameter.Name === name)?.Value?.trim();
    if (!value) throw new Error(`Parameter Store has no ${name}`);
    return value;
  });
}
