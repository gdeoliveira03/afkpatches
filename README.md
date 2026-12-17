# AFKPatches

Coming back to a game after months away? AFKPatches tells you what changed since you last played, with a link to the official post behind every claim.

**Status:** early, and online at https://afkpatches.vercel.app. Pick one of the games in `games.json` and the day you last played, and it shows the biggest changes since.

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
npm run update           # get new posts and sort them, for at most $0.05 of AI
npm run stats            # what's in the database
npm run coverage         # which games still post patch notes on Steam
npm run label            # label posts as patch or not, to score the classifier
npm run eval             # what scoring the classifier would cost
npm run classify         # what sorting your stored posts would cost
npm run brief -- rust 2026-06-01   # the biggest changes since that day
npm run ask -- rust "are workbenches still needed?"   # an answer from the patch notes
npm run ask:eval         # what scoring the answers would cost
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

That's a small test, and most of its labels came from the same family of AI models, so expect mistakes it can't show. The prompt has since gained one rule, that developer diaries about upcoming changes aren't patches. It was only checked on the first half, where it found 37 of 38 patches with one false alarm. A later edit says that announcing an update that's already out counts, even without details. That was only checked on the first half's 34 news posts, with the same single false alarm. Both halves' scores and mistakes are in `evals/patch-scores.json`.

`npm run eval`, `npm run ask:eval` and `npm run classify` only show a cost estimate. To run them for real, put an Anthropic API key in `.env` and add `-- --yes`. Each run has a spending limit, which you can change with `--max-cost`.

### Briefs

`npm run brief -- <game> <YYYY-MM-DD>` shows up to 10 of the biggest changes since that day, each with a link to its official post. Add `--all` for every change. It only uses posts that `npm run classify` has already sorted, so it calls no AI. Some games keep the full notes for big updates on their own site, so the brief links those updates and warns that changes may be missing.

### Questions

`npm run ask -- <game> "<question>"` answers from that game's patches. Add `--since <YYYY-MM-DD>` to say when you last played. It needs an Anthropic API key in `.env`, sends the question right away, and prints what it cost.

Claude Haiku 5.5 looks things up with three tools: search the notes, list the patches since a date, and read one patch. It only sees one game's patches. Every line it reads has a number, and every claim must list the lines that prove it, so the quotes and links come from the database, not from the model. A claim with no lines is dropped. A second request then sees only the answer and those lines, and cuts whatever they don't show. If nothing is left, the answer is "the patch notes don't cover this".

`evals/questions.json` has 60 test questions, written by AI (Claude) from the real notes. The notes don't answer 10 of them, so the right response is to say so. `npm run ask:eval -- --yes` checks three things: whether the agent answered or declined correctly, whether it cited a right patch and gave the key facts, and, using Claude Sonnet 5.5, whether the cited lines back up each claim. The questions are split into tuning and final halves like the posts below.

Scores on the final half, run once on 2026-12-17:

| | Score |
| --- | --- |
| Answered right | 25 of 25 |
| Declined when the notes don't say | 4 of 5 |
| Claims backed by their source | 55 of 56 |
| Cost per question | $0.0017 |

It's a small test, and an AI wrote the questions and checked the claims, so treat the scores as a rough guide. Both halves are in `evals/question-scores.json`.

### Why search doesn't use embeddings

Search is plain Postgres full-text search. I compared it with pgvector, using the bge-small model, on 50 new questions worded the way a player might ask, not the way the notes say it. "Both" merges the two result lists.

| | Words | Vectors | Both |
| --- | --- | --- | --- |
| Right patch in the top 8, searching the question as typed | 30 of 50 | 38 of 50 | 31 of 50 |
| Agent's answer was right, first run | 39 of 50 | 41 of 50 | 41 of 50 |
| Agent's answer was right, second run | 42 of 50 | 41 of 50 | not run |

Vectors are clearly better at raw questions. But the agent rewrites the question in the words the notes would use and tries again if that fails, which closes the gap. Most of its wrong answers came after it had already found the right patch, so better search wouldn't fix them. The rule, set before any scores, was to add vectors only if they gave at least 4 more right answers out of 50. They didn't, and they would more than double the storage search needs and add a model to run. A search box without an agent behind it would be a good reason to look again.

An AI (Claude) wrote the questions and graded the answers, so a difference of 2 or 3 means little. Every question and result is in `evals/search-comparison.json`.

### Web page

The page shows the same brief as the command, with a link you can share for each game and date. It's empty until you've run `npm run pull` and `npm run classify -- --yes`, which needs an Anthropic API key. Dates are in UTC.

If the server has an `ANTHROPIC_API_KEY`, each game page also has a question box. Each visitor gets 10 questions a day, and the site stops answering once it has spent $10 in a month. Both limits are in `src/allowance.ts`. Visitors can go past them with their own Anthropic key, which is used for that question and never stored on the server. Visitors are counted by a scrambled version of their IP address that changes every day. The daily limit trusts the `X-Forwarded-For` header, so put the page behind a proxy that sets it, as Vercel does.

The privacy page (`app/privacy/page.tsx`) describes afkpatches.vercel.app. If you host your own copy, change it to match your setup.

Search engines get `/sitemap.xml`, with one page per game that has updates. If you put the page online, set `SITE_URL` to its address (like `https://example.com`) so those links are right. On Vercel, turn on system environment variables instead. `npm run copy` fills the online database from your local one, so you don't pay to sort the posts again. It never replaces newer posts there with older ones.

### Nightly update

`npm run update` gets each game's new and edited posts, sorts them with Claude and makes them searchable. It needs an `ANTHROPIC_API_KEY` and stops at $0.05, which `--max-cost` changes. At about 6 new posts a day for 50 games, sorting costs around 10 cents a month. If it stops partway, the next run picks up what's left. It exits with an error if anything went wrong, so cron or any other scheduler can run it.

`infra/` runs it every night on AWS Lambda, set up with Terraform, and sends an email if 26 hours go by without a good run. To set it up with your own AWS account:

1. In Parameter Store, in the region you'll use (`us-east-1` unless you change `region`), add two SecureString parameters: `/afkpatches/database-url` and `/afkpatches/anthropic-api-key`.
2. Create `infra/terraform.tfvars` with `alert_email = "you@example.com"`. Git ignores it.
3. Run `npm run build:nightly`, then `terraform init` and `terraform apply` in `infra/`.
4. Click the link in the email AWS sends, or no alerts arrive. The alarm starts out on, until the first good run.

After changing the code or `games.json`, repeat step 3. Terraform keeps its state in `infra/terraform.tfstate` on your computer, so don't delete it.

### Test posts

`evals/patch-labels.json` lists 150 posts marked "patch", "not patch" or "unsure". They're used to score the classifier. They're split into two halves: the prompt may only be adjusted using the first, and the second gives the final score. The mix is balanced on purpose, so the score won't equal its accuracy on all posts. Most were labeled by AI (Claude), not by a person, and each entry says which.

## Limits

Some publishers don't post patch notes on Steam. Those games will be labeled "announcements only".

## License

[MIT](LICENSE). That covers the code. Patch notes belong to their publishers.

Not affiliated with Valve or Steam.
