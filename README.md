# AFKPatches

Coming back to a game after months away? AFKPatches will tell you what changed since you last played, with a link to the official post behind every claim.

**Status:** early. There is no app to use yet. Right now it collects every official Steam announcement for the games in `games.json` and checks which of those games still post their patch notes on Steam.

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
npm run label            # label posts as patch or not, to score the classifier (coming next)
npm test
npm run typecheck
```

Data goes into a local Postgres (PGlite) in `.data/`. To use your own Postgres, set `DATABASE_URL`.

To add a game, put its Steam app ID and name in `games.json`. The app ID is the number in its store page URL.

### Last-played dates

`npm run last-played -- <profile link>` checks whether Steam shares last-played dates for a profile. It needs a Steam API key in `.env` (copy `.env.example`).

In our test, Steam returned dates for the key's owner but not for a second account, so v1 will ask for the date instead of using Steam sign-in.

### Test posts

`evals/patch-labels.json` lists 150 posts marked "patch", "not patch" or "unsure". They'll be used to score the classifier that sorts patches from news. Most were labeled by AI (Claude), not by a person, and each entry says which.

## Limits

Some publishers don't post patch notes on Steam. Those games will be labeled "announcements only".

## License

[MIT](LICENSE). That covers the code. Patch notes belong to their publishers.

Not affiliated with Valve or Steam.
