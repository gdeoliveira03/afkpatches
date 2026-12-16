import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite loads its own WebAssembly files, so it can't be bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Stops `next dev` from writing an AGENTS.md into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
