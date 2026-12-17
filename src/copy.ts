// npm run copy   copies the local database to the one in COPY_TO_URL

import { copyDb } from "./copy-db.ts";
import { openDb } from "./db.ts";
import { indexPatches } from "./passages.ts";

const target = process.env.COPY_TO_URL;
if (!target || !/^postgres(ql)?:/.test(target)) {
  console.error("Put the connection string in .env as COPY_TO_URL. It starts with postgresql://");
  process.exit(1);
}

const from = await openDb(".data/pglite");
try {
  const to = await openDb(target);
  try {
    const { games, posts, post_reads } = await copyDb(from, to);
    await indexPatches(to);
    console.log(`Copied ${games} games, ${posts} posts and ${post_reads} sorted posts.`);
  } finally {
    await to.close();
  }
} finally {
  await from.close();
}
