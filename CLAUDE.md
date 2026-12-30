# Working on Glorious Anchor

Static site built by `scripts/build.js` from `feeds.json`, `picks.json`, `churches.json` and `articles/*.md`; deployed by
GitHub Actions to GitHub Pages at gloriousanchor.com. Read `README.md` for the architecture.

## One chat, one job list

The owner wants a single chat working on this project. Before building anything, pull the latest `main` and read
`HANDOVER.md`: it lists what exists, what is next and what has been decided. Never build something it lists as built.
Update it whenever any of that changes. Do not send the owner to another chat for part of the work without asking first.

## Routine for every user-facing change

1. Add a dated entry at the top of `CHANGELOG.md` (one line per feature, plain language for readers, newest first). The
   build publishes it as the "What's new" article at `/articles/whats-new/`.
2. If the change adds or renames a section or a visitor-facing feature, update the overview in
   `articles/2026-10-15-welcome-to-glorious-anchor.md` so it keeps describing everything the site does.
3. Run `npm test` and `npm run build:offline`; verify in headless Chromium when the change touches the frontend.
4. Commit on `claude/christian-news-aggregator`, fast-forward `main`, and push both. Pushing `main` deploys.

## Articles: the owner reads before anything goes public

- A new article Claude writes starts with `draft: true`. The build renders it as an unlisted preview at
  `/drafts/<slug>/` (noindex, not in cards, feeds or the sitemap). Send the owner that link and wait for approval.
- Remove `draft: true` only when the owner says to publish. Publishing announces the article to Telegram and X.
- Edits to an already published article may go straight out, unless they change its substance.

## Every article is primed for search before it is published

Do this for every article (the build prints a ⚠ line for anything missed):

- Title that leads with the phrase people search for; under 65 characters as shown in search. If the heading must be
  longer (a reader's question, say), add a shorter `searchTitle` for the tab, search results and previews.
- `summary` of 120–155 characters that names the key phrases and scriptures; it is the search snippet and the preview text.
- `keywords`: 5–10 phrases people would type, including scripture references. They go into the structured data.
- A real `image` (stored in `articles/images/`, under 200 KB), not the site default.
- 300+ words, with `##` subheadings that use the key phrases, and a closing "Questions this article answers" section
  whose headings are the exact questions people search, answered in two or three sentences each.
- Links to related articles and sections on the site, and `categories` so it sits in the right tabs.
- `updated:` when a published article is substantively changed.

## What the owner has asked for in the writing

- An article is about the event itself: what happened, who, where, the evidence, the Scripture. Never build it around what
  a viral post or its author got wrong, and do not feature the person whose post brought the story in.
- Research every claim from the original source before writing. Say what is not known. Mistakes are expensive.
- The site is for the whole world. Do not present it, or GAIN, as belonging to one country.
- Times in posts are given in GMT with a link to https://gloriousanchor.com/pray/, which shows each visitor
  their own time. Never one country's time on its own. A link must land on the exact thing it promises, not the top of a page.
- Prayer points carry no dates and no days of the week, so people can pray them whenever they wish.
- A guest writer's words stay theirs: correct spelling only, and ask when a word is unclear. The owner's name does not
  appear inside Apostle Cyril's prayers. A writer's page shows only what the writer wants public: never a date of birth
  or a street address.
- Link related pieces to each other: the FESTAC 77 article, "Nigeria before and after", both sets of prayers and the film.
- Covers should be striking and true to the story. A video's thumbnail is its opening picture.
- The Holy Spirit tab is only for teaching about the Holy Spirit. "pitn" means Prophecy in the News.
- The Roys Report was removed from the sources and its pages taken down at the owner's request. Do not add it back.
- "Gideon's army" is GAIN's prayer warriors group.

## Money, posting and other people's sites

- Posts to Telegram and X cost money or cannot be taken back: check the text first and send each one exactly once. X posts
  carry the trending tags that truly fit the story (the "trends" workflow finds them), never unrelated ones.
- Paid image, film and voice runs need a cap and the owner's yes first. Try one before making many.
- Never get around a site's check for robots. No Russian map services.
- Store submissions, legal declarations and payments are the owner's to press.
- This repository and its Actions logs are public. Never put members' names, private email addresses, phone numbers, Zoom
  meeting numbers, passcodes, join links or keys in either. Nothing from the owner's other apps goes in here.

## Working with the owner

- Plain words, short steps, one thing at a time, with the exact link or button. Do everything that can be done for them.
- They often read on a phone. Say what is finished, what is not, and what has not been tried.

## Conventions

- Vanilla HTML/CSS/JS in `src/`; no frameworks. Keep pages fast: no new third-party scripts without a reason.
- Owner-facing tasks go in GitHub issue #2 ("My to-do list"); automated feed problems appear in the `feed-health` issue.
- Never commit secrets. Keys live in GitHub Actions secrets and are read through `${VAR}` placeholders in `feeds.json`.
