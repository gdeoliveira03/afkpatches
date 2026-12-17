# AFKPatches

Coming back to a game after months away? AFKPatches tells you what changed since you last played, with a link to the official post behind every claim.

**Status:** early. The web page runs on your own machine but isn't online yet. Pick one of the games in `games.json` and the day you last played, and it shows the biggest changes since.

## What v1 will do

- Pick a game and the date you last played, and get a short brief of the biggest changes.
- Ask follow-up questions, like "is my build still good?". Answers come only from official patch notes, with links, and it says so when the notes don't cover something.
- Read a public page for each game without signing in.
- Publish accuracy test scores in this repo.
- Run on your own machine with Docker Compose and your own AI key.

It will be free, with a small daily limit on AI questions.

## Run what's here

Needs Node 24 or newer. Collecting posts needs no API key or database setup.

```
npm install
npm run pull             # every game in games.json
npm run pull -- 252490   # just one, by Steam app ID
npm run stats            # what's in the database
npm run coverage         # which games still post patch notes on Steam
npm run label            # label posts as patch or not, to score the classifier
npm run eval             # what scoring the classifier would cost
npm run classify         # what sorting your stored posts would cost
npm run brief -- rust 2026-06-01   # the biggest changes since that day
npm run dev              # the web page, at http://localhost:3000
npm run copy             # copy your local database to the Postgres in COPY_TO_URL
npm test
npm run typecheck
```

Data goes into a local Postgres (PGlite) in `.data/`. Only one program can have it open, so stop the web page before running the other commands. To use your own Postgres, set `DATABASE_URL`.

To add a game, put its Steam app ID and name in `games.json`. The app ID is the number in its store page URL.

### Last-played dates

`npm run last-played -- <profile link>` checks whether Steam shares last-played dates for a profile. It needs a Steam API key in `.env` (copy `.env.example`).

In our test, Steam returned dates for the key's owner but not for a second account, so v1 will ask for the date instead of using Steam sign-in.

### Sorting patches from news

The classifier sends each post to Claude Haiku 5.5, which says whether it's a patch and lists the main changes, each with a size and a quote from the post. A change is dropped if its quote isn't really in the post. A game's coverage label needs a post that the classifier calls a patch and that reads like detailed notes, so big announcements alone don't count.

On the 74 labeled posts kept for the final score:

| | Patches found | Right when it says "patch" |
|---|---|---|
| Classifier | 41 of 42 (97.6%) | 95.3% |
| Keyword rule | 37 of 42 (88.1%) | 94.9% |

That's a small test, and most of its labels came from the same family of AI models, so expect mistakes it can't show. Both halves' scores and mistakes are in `evals/patch-scores.json`.

`npm run eval` and `npm run classify` only show a cost estimate. To run them for real, put an Anthropic API key in `.env` and add `-- --yes`. Each run has a spending limit, which you can change with `--max-cost`.

### Briefs

`npm run brief -- <game> <YYYY-MM-DD>` shows up to 10 of the biggest changes since that day, each with a link to its official post. Add `--all` for every change. It only uses posts that `npm run classify` has already sorted, so it calls no AI. Some games keep the full notes for big updates on their own site, so the brief links those updates and warns that changes may be missing.

### Web page

The page shows the same brief as the command, with a link you can share for each game and date. It's empty until you've run `npm run pull` and `npm run classify -- --yes`, which needs an Anthropic API key. Dates are in UTC.

Search engines get `/sitemap.xml`, with one page per game that has updates. If you put the page online, set `SITE_URL` to its address (like `https://example.com`) so those links are right. On Vercel, turn on system environment variables instead. `npm run copy` fills the online database from your local one, so you don't pay to sort the posts again.

### Test posts

`evals/patch-labels.json` lists 150 posts marked "patch", "not patch" or "unsure". They're used to score the classifier. They're split into two halves: the prompt may only be adjusted using the first, and the second gives the final score. The mix is balanced on purpose, so the score won't equal its accuracy on all posts. Most were labeled by AI (Claude), not by a person, and each entry says which.

## Limits

Some publishers don't post patch notes on Steam. Those games will be labeled "announcements only".

## License

[MIT](LICENSE). That covers the code. Patch notes belong to their publishers.

Not affiliated with Valve or Steam.
