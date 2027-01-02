# Glorious Anchor

**Christian news, voices and video, anchored in one place.**

Glorious Anchor is a fast, static aggregator for the Christian web. A build script pulls public feeds from Christian
news outlets, faith-and-culture magazines, teaching ministries, personal writers and Substacks, YouTube channels and
social communities. It normalises and de-duplicates everything into one readable page. GitHub Actions rebuilds the site
every hour and publishes it to GitHub Pages, so there is no server to run and nothing to pay for.

> *We have this hope as an anchor for the soul, firm and secure.* — Hebrews 6:19

## What it gathers

| Section | Kind | Examples |
| --- | --- | --- |
| News | news | Christianity Today, The Christian Post, Religion News Service, Baptist Press, CNA, Premier, CBN News, WORLD |
| Faith & Culture | article | RELEVANT, The Gospel Coalition, Mere Orthodoxy, First Things, Plough, Crossway |
| Teaching & Devotional | article | Desiring God, Ligonier, Our Daily Bread, Bible Gateway Blog, Got Questions |
| Writers & Blogs | article | Tim Challies, Kevin DeYoung, Ann Voskamp, Trevin Wax, Scot McKnight, Jemar Tisby, Kristin Du Mez |
| Prophecy in the News | article, video | Our own articles on current events read in the light of Scripture, plus Lamb & Lion Ministries, Prophecy Watchers, Prophecy News Watch and Endtime Ministries |
| The Holy Spirit | news, article | Charisma News, Charisma Magazine, The Pneuma Review, Influence Magazine |
| YouTube | video | BibleProject, Desiring God, Ligonier, Mike Winger, Cliffe Knechtle, Elevation Worship, Bethel Music |
| Radio | audio | The Briefing, BibleProject Podcast, Truth for Life, Renewing Your Mind, The Holy Post, Gospelbound, Focus on the Family |
| Social | social | r/Christianity, r/TrueChristian, r/Reformed, r/Catholicism, Bluesky accounts |
| Picks | pick | Any single link you choose: an article, an X post, a TikTok, a YouTube video, an Instagram or Facebook post |
| Instagram accounts | social | Official Meta Graph API, no scraping: `"type": "instagram"` (see below) |
| X / TikTok / Facebook accounts | social, video | Through your own feed server, see [server/README.md](server/README.md) |

**Top Stories** mixes every section, capped per source so a busy channel or subreddit cannot crowd out the rest.

## Section landing pages

Every category except Top Stories and Our Articles is also built as a page of its own at `/<slug>/` (`/news/`, `/eschatology/`, `/writers/` for Writers & Blogs, …): the same app opening on that category, with its own title, description, an intro heading, the category's latest cards prerendered, CollectionPage + ItemList + breadcrumb JSON-LD, and a sitemap entry. A category's `slug` in `feeds.json` overrides its id (needed when the id is a fixed path such as `articles`); categories covered by a brand page (`/tv/`, `/radio/`) use that page. Every page's footer links all sections.

## Features

- Search across headlines, summaries, video descriptions and posts, with highlighting (press `/` to focus)
- Filter by source; sort newest-first or group by publisher; show only articles, videos, audio or posts
- Content-type badges, play overlay for videos, inline player for podcast episodes, quote styling for social posts, author bylines
- **Branded entry pages**: `/tv/` (GAIN TV) and `/radio/` (GAIN Radio) are the same app opening on one section, with their own name, tagline and share card; configured under `site.brands` in `feeds.json`, so other network domains can redirect to them. The redirect sites for gaintv.app and gainradio.app live in [`redirects/`](redirects/README.md)
- **Find a church**: nearby churches from OpenStreetMap plus your own listed directory, with map and directions
- **My Feed**: follow just the publishers, writers, channels and communities you want, with a source picker; choices are stored in your browser only
- Save items for later (stored in your browser only)
- Installable mobile app (PWA) with offline reading; light/dark theme, keyboard accessible, no trackers, no cookies
- Resilient builds: if a feed is down, its recent items from the previous build are kept

## Mobile app

Glorious Anchor is a Progressive Web App, so it installs like a native app from the browser with no app store:

- **iPhone / iPad**: open the site in Safari, tap Share, then **Add to Home Screen**.
- **Android**: open the site in Chrome and tap **Install** (the download icon in the header, or the browser's own prompt).
- **Desktop**: Chrome and Edge show an install icon in the address bar.

Once installed it opens full-screen with its own icon, keeps the last headlines for offline reading, offers home-screen
shortcuts to My Feed, YouTube and Saved, and updates itself after each hourly rebuild (a "new version" banner appears).

If you later want listings in the App Store or Google Play, the same code can be wrapped without a rewrite using
[PWABuilder](https://www.pwabuilder.com) (generates store packages from the live URL) or
[Capacitor](https://capacitorjs.com) (a native shell around the web app, with access to push notifications).

## Quick start

```bash
npm install
npm run build          # fetches live feeds -> dist/
npm run serve          # http://localhost:8080
```

Offline (no network) you can build from the test fixtures instead:

```bash
npm run build:offline
```

Run the unit tests with `npm test`.

## Configuring sources

Everything lives in [`feeds.json`](feeds.json). Each source has an `id` (unique, stable), a `name`, a `category`
(one of the `categories` ids other than `top`), a `kind` (`news`, `article`, `video`, `audio` or `social`; `audio` sources are podcast feeds and get an inline player) and optionally
`featured: true` to give it more room on the front page.

```jsonc
// Any RSS/Atom feed (news sites, blogs, Substack, podcasts)
{ "id": "challies", "name": "Tim Challies", "url": "https://www.challies.com/feed/", "category": "articles", "kind": "article" }

// YouTube channel by handle (resolved to a channel id at build time and cached) or by channelId
{ "id": "yt-bibleproject", "name": "BibleProject", "type": "youtube", "handle": "@bibleproject", "category": "video", "kind": "video" }
{ "id": "yt-x", "name": "Some Channel", "type": "youtube", "channelId": "UCxxxxxxxxxxxxxxxxxxxxxx", "category": "video", "kind": "video" }

// Social
{ "id": "r-reformed", "name": "r/Reformed", "type": "reddit", "subreddit": "Reformed", "category": "social", "kind": "social" }
{ "id": "bsky-rns", "name": "Religion News Service", "type": "bluesky", "handle": "religionnews.com", "category": "social", "kind": "social" }
{ "id": "masto-x", "name": "Someone", "type": "mastodon", "instance": "mastodon.social", "user": "someone", "category": "social", "kind": "social" }
```

- **Substack**: use `https://<name>.substack.com/feed`.
- **Your own articles**: point an entry at your blog's feed and give it `"featured": true`.
- **Pause a source** without deleting it: `"enabled": false`.
- **Instagram** (any Business or Creator account, which most ministries and outlets are): add
  `{ "id": "ig-bibleproject", "name": "BibleProject on Instagram", "type": "instagram", "username": "bibleproject", "category": "social", "kind": "social" }`.
  One-time setup: run `node scripts/instagram-setup.js` on your computer (instructions are printed in the file) and add
  the two values it prints as GitHub secrets `IG_USER_ID` and `IG_ACCESS_TOKEN`. The token does not expire.
- **Fallbacks**: any source may list other ways to fetch the same account, tried in order when the primary fails:
  `"fallbacks": [ { "type": "rssbridge", "bridge": "Twitter", "params": { "context": "By username", "u": "BibleProject" } }, { "url": "https://rss.app/feeds/XXXX.xml" } ]`.
  The build log and `meta.json` say when a fallback was used.
- **Blocked by the publisher?** Some sites (Substack, Desiring God, Reddit, ...) refuse requests from GitHub's
  datacenter IP range. We do not go round a refusal: use the publisher's open podcast or YouTube
  channel, or write and ask them to let `GloriousAnchorBot` in.
- **Alerts**: the hourly build tracks consecutive failures per source. When any source has failed three builds in a
  row, the workflow opens (or updates) a GitHub issue labelled `feed-health` listing what is down and the last error, and
  closes it when everything recovers. GitHub emails you about the issue, so an expired cookie or a dead feed is noticed
  within hours.
- **X, Instagram, Facebook, TikTok accounts** publish no public feeds. Run the small feed server in
  [`server/`](server/README.md) (Docker, one command) and add sources with `"type": "rsshub"` or `"type": "rssbridge"`.
  Disabled examples are already in `feeds.json`. A hosted alternative such as rss.app also works: paste its feed URL as a
  normal `url` source.
- `limits` controls items per feed, how many hours of history to keep, timeouts and concurrency.

## Church finder

`gloriousanchor.com/church-finder/` (also reachable at `/churches/`) finds Christian churches near a visitor: by their location or any town, within a chosen
radius, listed nearest-first with a map, denominations, websites and directions. Results come from OpenStreetMap
(worldwide, free, no key) merged with your own directory in [`churches.json`](churches.json), which shows first with a
"Listed" badge. Add churches from the admin (Churches tab) or by editing the file; addresses are located automatically
at build time and cached. Give `lat`/`lng` directly for precision.

**Writer profiles.** `writers.json` lists the people who write for the site (name, title, ministry, address, contact details, bio, photo). Each gets a page at `/writers/<slug>/` with their articles; an article whose `author:` names a writer, with or without the title, links its byline there and carries an "About the writer" box (`scripts/lib/writers.js`). The file is public, so only what a writer wants published goes in it, and never a date of birth.

Where the churches come from: with the `GEOAPIFY_KEY` repository secret set, the finder asks Geoapify (the same OpenStreetMap data on dependable servers) for the hundred nearest Christian places of worship, with a "Show more churches" button for the next hundred; one page costs six of the free plan's 3,000 daily credits. Without the key, or when Geoapify cannot be reached, it uses Photon and Nominatim for a quick nearest-first answer and the public Overpass servers for the complete list when they are able to give it. `node scripts/finder-check.js` (the "Check the church finder" workflow) opens the live finder in a real browser and reports what a visitor gets.

## Members' area

`/members/` lets members of the network sign in (Google, or a one-time link sent by email; no passwords), fill in a
short profile, and see the links to the network's groups. `/privacy/` is the privacy notice that goes with it. Both
pages are built **only when `site.firebase` is set** in `feeds.json`:

```json
"firebase": { "apiKey": "…", "authDomain": "….firebaseapp.com", "projectId": "…", "appId": "…" }
```

With the block alone the two pages exist but nothing links to them, so sign-in can be tried first at `/members/`.
Set `"membersOpen": true` beside it to show the "Members" links on the home and section pages and list the
privacy notice in the sitemap.

Set `"membersApproval": false` while every group link is for every member (the case today: only the Main Sanctuary
link is listed). The page then says nothing about approval: the profile's teams carry no "an administrator approves
this" note, members are not told they are waiting, and the administrators' card has no requests and no choice of
who sees a link. Remove the line to bring the approval step back; `firestore.rules` is the same either way.

That block is the web app's config from the Firebase console (Project settings → Your apps). It is not a secret: it
only says which project the page talks to. What protects the data is `firestore.rules`.

- **Where things live.** Accounts are in Firebase Authentication. Firestore holds `members/{uid}` (the profile),
  `groups/{id}` (label, https link, note, order, audience), `approvals/{uid}` (which approval-only teams an
  administrator has approved or declined for that member) and `admins/{email}` (who is an administrator).
- **Who can do what** (`firestore.rules`). Only people signed in with a proven email can read or write anything. A
  member reads and writes their own profile. A group link whose audience is `all` is shown to every member; a link
  whose audience is a team (`pastors`, `media`: the teams marked as needing approval in `scripts/lib/members.js`)
  is shown only to members an administrator has approved for that team. A member asks by ticking the team in
  their profile; administrators see the requests on the members' page and approve or decline them there, and can
  take an approval away again. Administrators read every profile and edit the group links. Nobody can approve
  themselves or make themselves an administrator. There is no server, so administrators are not emailed about a
  new request: they see it the next time they open the members' page.
- **Owner-side upkeep, by hand** (no key needed). Publish the rules by pasting `firestore.rules` into the Firebase
  console (Firestore → Rules → Publish); do it again whenever that file changes. Make someone an administrator by
  adding a document to the `admins` collection (Firestore → Data) whose Document ID is their email address in
  small letters; delete the document to remove them.
- **Owner-side upkeep, automated** (`.github/workflows/members.yml`, `scripts/members-admin.js`). Only where the
  Google account allows service account keys (organisation accounts block them by default): with the
  `FIREBASE_SERVICE_ACCOUNT` secret the workflow publishes `firestore.rules` whenever it changes and makes the
  addresses in the `MEMBERS_ADMINS` secret the administrators. Without the secret it does nothing. The repository
  is public, so the workflow prints counts only, never an address.
- **The name in Google's sign-in window.** Google shows the address the sign-in window is opened from. So that it
  says `gloriousanchor.com` and not the project's `firebaseapp.com` address, the site serves Firebase's sign-in
  helper pages itself at `/__/auth/` (copied into `src/__/` by the "Sign-in helper" workflow,
  `scripts/vendor-auth-helper.js`) and `site.firebase.authDomain` is our own domain. The project's OAuth client
  (Google Cloud console → Credentials → Web client) must list `https://gloriousanchor.com` as an authorized
  JavaScript origin and `https://gloriousanchor.com/__/auth/handler` as an authorized redirect URI. To go back,
  set `authDomain` to `<project>.firebaseapp.com`.
- **The page's code.** `scripts/lib/members.js` renders the pages; `src/members/members.js` is the browser side.
  Firebase's own browser files are served from our site (`src/members/vendor/`, copied by
  `node scripts/vendor-firebase.js` after `npm i --no-save firebase`), so nothing loads from another host until a
  visitor presses "Continue with Google", when Firebase opens Google's own sign-in window.
- **Tests.** `test/members.test.js` runs with `npm test`. `npm run test:members` (needs Java and
  `npm i --no-save firebase-tools`, plus Playwright) starts Firebase's local emulators and checks the rules as
  different people, then drives the real page in headless Chromium: email-link sign-in, profile, group links,
  administrator tools, account deletion. Google's sign-in window is not covered there; check it on the live site.

### The Android app (Google Play)

The Play Store app is a Trusted Web Activity: a thin Android package (`com.gloriousanchor.app`) that opens the site
full screen in Chrome's engine, so the app is always the live site and needs a new upload only when its name, icon
or shortcuts change. It is described in `android/twa-manifest.json`; `scripts/android-project.mjs` writes the Android
project from that with `@bubblewrap/core` (the library behind Google's Bubblewrap), and the **Android app** workflow
(`.github/workflows/android.yml`, started by hand) compiles it and signs an `.aab` for Google Play and an `.apk` for
trying on a phone. Each run's number is the app's version code, so every build can be uploaded.

- **The upload key** is made once on the owner's computer and lives only in the secrets `ANDROID_KEYSTORE` (the `.p12`
  file in base64) and `ANDROID_KEYSTORE_PASSWORD`. Without them the workflow signs with a throwaway key, which only
  proves the build works.
- **`src/.well-known/assetlinks.json`** is the site vouching for the app. It must list the SHA-256 fingerprint of
  Google's app signing key (Play Console, App signing) and of the upload key (printed by the workflow); until it
  does, the app shows a browser address bar.
- `android/store-listing.md` holds the draft text for the Play listing.
- A build signed with the upload key is also put on the `android-release` branch, so it can be fetched without
  signing in. `android/PLAY-CONSOLE.md` lists what is left to do in the Play Console.

### The Prayer Room (Zoom) and attendance

The Prayer Room is one Zoom meeting that members enter from the members' page. `bridge/worker.js` is a small Cloudflare
Worker (free plan) that sits between the page, Zoom and Firestore:

- `POST /join`: the page sends the member's sign-in token; the bridge reads their profile with it (so Firestore checks
  who they are), registers them for the room in Zoom (once: Zoom allows three registrations a day for one address)
  and returns their personal joining link, kept in `roomLinks/{uid}`. Zoom sends no email: the link is only ever
  given on the page.
- **A link is normally switched off.** The room is set so that nobody gets in until approved (`approval_type 1`).
  Pressing Join approves the member's registration for `LINK_MINUTES` (5); it is denied again as soon as Zoom reports
  them in the room (`LINK_OFF = "on-join"`; `"on-leave"` keeps it on until they leave), or when the minutes pass (a
  check every 2 minutes). A link that was saved or passed on therefore opens nothing, and someone who registers
  themselves on Zoom's own page stays unapproved. Upkeep denies anyone approved who should not be. This needs the
  Zoom scopes `meeting:update:registrant_status:admin` and `meeting:delete:registrant:admin`.
- **A first name and a last name are both required**: by the profile form (two boxes, saved together as `name`), and by
  the bridge, which turns back a one-word name before Zoom is asked (Zoom refuses a registration without a last name).
- **Zoom's limits shape this.** Zoom allows 3 registrations a day for one address (so a member is registered once,
  and the host is recognised from `/users/me` instead of being registered) and **10 status changes a day for one
  registration**, counted from midnight GMT. A visit costs two changes, so the bridge counts them per member
  (`changeDay`, `changes` in `roomLinks`): the first four visits of a day switch the link off each time; from the
  fifth, the link is left on until midnight so the member is never shut out.
- `POST /host-key`: the leader of the watch going on now (from ten minutes before it until its end) is given the room's
  host key, so that they can claim host in Zoom and mute people. Nobody else is, administrators included. Zoom no longer
  tells programs the key, so an administrator types it in on the altar ("Set up the altar"); it is kept in `altar/hostkey`,
  which only the bridge can read. It opens every meeting of that Zoom login: when a leader steps down, change it in Zoom
  and then on the altar.
- **Unmuting:** the room asks people once whether hosts may unmute them (`request_permission_to_unmute_participants`; it
  needs "Request permission to unmute" on in the Zoom account). Those who refuse are asked each time.
- A device signed in to Zoom as the room's host always comes in as the host, whatever link was used. Such a visit is
  recorded under the host's own member account (`hostUid` in `bridge/room`, learned when the host presses Join).
- `POST /zoom/webhook`: Zoom reports who came in and left. Each stay becomes one `attendance/{id}` document (member's
  account id and name, or a guest's display name; time in, time out, seconds). `room/state` holds "open, N praying".
  Messages are accepted only with Zoom's signature (`ZOOM_WEBHOOK_SECRET`).
- Every 10 minutes: upkeep. The room is a daily meeting with 60 dates, because that is the only kind that both takes
  personal links and can be renewed; upkeep moves the dates forward before they run out (links stay the same), closes
  records whose "left" message was lost, and creates the room if `ROOM_AUTOCREATE = "true"` and there is none.
- `POST /forget`: called by "Delete my account"; removes the member's attendance, link and Zoom registration.

The bridge keeps nothing itself and has no database of its own. It writes to Firestore as one ordinary Firebase account
(`BRIDGE_EMAIL`), whose account id is named in `firestore.rules` (`function bridge()`); its password is worked out from
the Zoom secrets at deploy time and is stored nowhere else. Members read only their own attendance; administrators
read everyone's (the "Prayer Room attendance" card).

Switching it on:

1. Secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (plus the three `ZOOM_…` ones). The **Prayer Room
   bridge** workflow then deploys the Worker and prints its address.
2. Publish `firestore.rules` (Firebase console, Firestore, Rules).
3. In the Zoom app (Feature, Event Subscriptions) add the address `<worker>/zoom/webhook` with the events *Start
   Meeting*, *End Meeting*, *Participant/Host joined meeting* and *Participant/Host left meeting*; save its Secret
   Token as the secret `ZOOM_WEBHOOK_SECRET` and run the workflow again.
4. Set `ROOM_AUTOCREATE = "true"` in `bridge/wrangler.toml`; within 10 minutes the room exists.
5. Put the Worker's address in `feeds.json` as `"prayerRoom": { "bridge": "https://…workers.dev" }`. The members' page
   then shows **Join the Prayer Room**, and the privacy notice gains its Prayer Room section.
   With `"preview": true` beside it, only administrators see the card, so the room can be tried before members do;
   remove `preview` to open it to every member.

Tests: `npm test` covers what the bridge refuses; `npm run test:bridge` runs it whole against the Firebase emulators
and a stand-in for Zoom, with the members' page in a browser (needs Java, `firebase-tools` and Playwright).

### The prayer altar (watches, requests, reminders)

Prayer day and night, kept by members in weekly watches, each led by a pastor. It lives in the members' area as tabs
(`scripts/lib/altar.js` for the markup, `src/members/altar.js` for the behaviour) and is run by the same Worker
(`bridge/altar.js`: `/altar`, `/requests`, `/device`, and a run every two minutes).

- **Each part starts closed.** Administrators see the altar, prayer requests and the daily guide straight away, with a
  link on each to open it to every member. No deployment is needed, and closing deletes nothing. The altar has a step
  in between, "Open to pastors first": pastors and heads of ministry see the times and offer to lead, and members see
  nothing. Anyone named to lead always sees their own times, whether it is open or not.
- **Choosing takes two steps:** which days (weekdays, weekend, or single days), then which time. A team is the same hour
  on several days (`TEAMS` in both `altar.js` files) and is taken, changed or given up as a whole. "Weekdays" are Monday
  to Friday in GMT; the page shows the days as they fall for the visitor (Sunday to Thursday evenings in New York for
  a watch between 00:00 and 05:00 GMT).
- **Weekdays or weekend, not both:** one set of people keeps Monday to Friday and another Saturday and Sunday (in GMT). A member
  cannot choose, or wait for, a watch of the other set; an administrator naming a leader still can.
- **"Your prayer times"** stands above the tabs, so a member sees their days, times and next watch on every tab.
- **Setting up:** choose the length of a watch (1, 2, 3, 4 or 6 hours), the hours at which watches start (`first`, the hour in
  GMT of the first watch of a day, so the last one may run past midnight GMT; moving it moves everyone's watch with it), the places in each and how many one member may
  hold; then press Manage beside a time to name its leader, for one day, the weekday team, the weekend team or every day. A
  weekday team needs a limit of at least 5. Pastors can also offer to lead, and an administrator accepts.
- **Hours within a watch** (`bridge/hours.js`): the leader keeps the whole watch; anybody else may take some of its hours,
  kept as `people[uid].part[watch] = [from, to]` in hours from its start, and nothing for the whole watch. Reminders, the
  register, the prayer clock, the partner's place and the units given on confirmation all go by those hours.
- **The register** (`bridge/register.js`, `POST /register`, administrators only): for the people an administrator puts
  on it, whether each watch was kept. Everybody else simply prays and is never marked. Who is expected is noted when a
  watch begins (in `book.closing`), so later changes do not rewrite the past; about a quarter of an hour after it ends
  the Prayer Room's attendance is added and the day is kept in `altar/register-YYYY-MM-DD`, with names apart in
  `altar/register-names`. Only bare facts are kept (minutes in the room, minutes after the start, notice given); present,
  late, absent and excused are worked out from the rules when somebody looks. An administrator can correct an entry,
  leave a watch out for everyone, and download a month. Kept for 400 days.
- **Allowances** (`bridge/allowances.js`, `POST /allowances`, administrators only): what the register comes to, in units, in two
  payments a month: the 1st to the 15th and the 16th to the end (by when a watch began, in GMT). A person has units shared over the prayer times of a full month and units always given. The value of a
  unit, the rate and everybody's units are typed on the page and kept in `altar/allowances`; no amount belongs in this
  repository. Everyone with units belongs to one watch: the page warns when
  somebody has none, more than one, or other days than their full month. A finished payment can be approved, which keeps its figures as they stood; the
  second is the whole month less what the first gave, so it also settles anything corrected since. Nothing is paid from the site.
- **Serving on a watch** (`bridge/claims.js`, `src/members/claims.js`, `POST /claims`): an administrator sends a private link
  (`/members/#serve=...`). Whoever has it chooses a role and one watch and agrees to the record; an administrator presses
  Confirm, which puts them on the watch, on the register and among those with units, in place of any other watch they
  had. From then on they cannot take, change or give up a watch themselves (nor can anyone else on the register who has
  one); an administrator does it. The roles, their units and the link's code are typed on the page and kept in `altar/claims`; none of them belongs
  in this repository. Somebody confirmed sees their own time and the Prayer Room's Join button even before the altar
  and the room are open to every member, and those on the register get reminders.
- **Changing:** with room, a change happens at once. When the watch is full the member keeps theirs and waits; they
  are moved, and told, when a place comes free or when somebody wants to change the other way.
- **Where it is kept:** single JSON documents under `/altar` in Firestore (`book`, `requests`, `notices`, `devices`,
  `keys`), which only the bridge may read or write. A change is written only if nobody wrote in between, so a last
  place is never given twice. Watches are fixed in GMT and shown in local time.
- **Reminders** are Web Push, encrypted for each browser. The signing key is made by the bridge the first time and kept
  in `altar/keys`; deleting it makes everyone turn reminders on again. Android and computers work at once; an iPhone
  needs the site added to its Home Screen. Everyone can add their watch to a calendar instead.
- **The daily guide** is `src/members/guide.json`: one scripture (King James) and three prayer points for each day of the
  month.
- **Before it works,** `firestore.rules` must be published in the Firebase console. Until then members notice nothing
  and administrators see a message saying so. The "Prayer Room bridge" workflow prints whether it is done.

Tests: `npm test` for the rules of switching, teams and encryption (on a stand-in for Firestore, `test/fake-store.js`), `npm run test:altar` for the whole, in a browser.

## Search engines (SEO)

Every build also produces `sitemap.xml` (home, article index, each article, the church finder and each listed church),
pre-renders the latest headlines into the home page HTML so crawlers see content without JavaScript, and adds
structured data: Organization and WebSite on the home page, Article on each of your articles, Church (address, map
position, service times) on each listed church's page at `/churches/<name>/`. Every page carries a canonical URL and
social preview tags (`assets/social.jpg` by default). `robots.txt` points at the sitemap and keeps `/admin/` out.

One-time steps for you: add the site in Google Search Console (verify with a DNS TXT record at your registrar, or
paste the HTML-tag code into the admin's Settings tab), submit `https://gloriousanchor.com/sitemap.xml`, and tick
Enforce HTTPS in GitHub Pages settings. Then publish original articles and fill the church directory; those are the
pages that rank.

## Admin page

Everything below can also be done from **gloriousanchor.com/admin/** without touching files: add and pin picks, add,
pause or feature sources, write and edit articles (with image upload and preview), change site settings, see build
status and feed health, and trigger a rebuild. It talks straight to this repository through GitHub's API, so there is
no server and every change is still a normal commit.

One-time setup: create a fine-grained personal access token at GitHub → Settings → Developer settings → Fine-grained
tokens, limited to this repository, with **Contents: Read and write** and **Actions: Read and write**. Paste it into
the admin page; it is stored only in that browser. Sign out from the Settings tab to forget it. The page is not
indexed by search engines and is useless without a token.

## Our Articles: publish your own writing

Drop a Markdown file into [`articles/`](articles/) and the next build turns it into a page at
`gloriousanchor.com/articles/<name>/`, a card on the front page under the **Our Articles** tab, and an entry in the
site's own feed at `/articles/feed.xml` that others can subscribe to. On GitHub: open the `articles` folder, click
**Add file → Create new file**, name it like `2026-10-20-my-title.md`, paste the text below, and commit.

```markdown
---
title: Why we started Glorious Anchor
date: 2026-10-20
author: Your Name
summary: One or two sentences shown on the card.
image: images/sunrise.jpg
pinned: true
---

Write the article here in Markdown. **Bold**, *italic*, ## headings, lists, quotes and links all work.
```

- `title` and `date` are the only required lines. The date part of the file name is used if `date` is missing.
- `image` is a file you uploaded to `articles/images/`, or a full `https://` URL. Optional.
- On Top Stories the lead slot is a **From our writers** slider (`writersSlider` in `src/app.js`) of own articles from the last 30 days, newest first, at most eight. The slider always opens on the newest article; while the page stays open it advances one slide every two hours. Readers swipe or use the arrows and dots.
- `pinned: true` makes the article lead the front page for three days from its date; `pinned: 2026-10-30` keeps it there until that day and `pinned: always` for good (`scripts/lib/pins.js`). `draft: true` keeps it out of the build until you remove it.
- Edit a file to update the article; delete it to unpublish. The address comes from the file name after the date.

### What's new

`CHANGELOG.md` is published as the article at `/articles/whats-new/`, dated by its newest heading. Add a dated entry at
the top whenever a feature ships; the welcome article should keep describing the whole site.

## YouTube reliability

YouTube's RSS feed server (`youtube.com/feeds/videos.xml`) answers GitHub's runners with sporadic 404s and 500s, at times for most channels in a build. The build retries each channel up to three times, and when a `YOUTUBE_API_KEY` secret is set it falls back to the YouTube Data API (`scripts/lib/youtube.js`): the channel's uploads playlist, 1 quota unit per call against a free 10,000-unit daily quota. Create the key in Google Cloud Console (APIs & Services → Credentials → API key, with "YouTube Data API v3" enabled) and add it under Settings → Secrets and variables → Actions.

## Gone videos

Churches often stream a service and then hide or delete the recording, while the feed entry lingers and YouTube serves a grey placeholder thumbnail. `scripts/lib/videos.js` asks YouTube's oEmbed endpoint about each video (404 = deleted; 401 = private or merely not embeddable, told apart by whether a real thumbnail exists) and drops the gone ones; results are cached in `dist/data/video-cache.json`, re-checking fresh videos every 12 hours for three days. The thumbnail is checked as well: YouTube answers 404 with a grey placeholder image for a video that has no picture yet (browsers display it regardless), so such videos keep their card but get the cover tile.

## Hiding a story

`feeds.json` → `"hidden"`: a list of story ids (the part after `/s/` in a story link) or links; a link hides every story whose address starts with it (a publisher section, say). Applied after dedupe on every build (`applyHidden` in `scripts/lib/articles.js`), so the story leaves the cards, the digest, the feeds and its `/s/` page. Editable in the admin under Settings → Hidden stories.

## Picks: single links you choose

[`picks.json`](picks.json) holds hand-picked URLs. Paste any link and the build turns it into a card using the page's own
preview data (Open Graph tags), or the public oEmbed endpoint for X, TikTok and YouTube. Fetched data is cached for a week.

```jsonc
{ "url": "https://www.christianitytoday.com/2026/10/some-article", "note": "Worth your time this week.", "pinned": true }
{ "url": "https://x.com/BibleProject/status/1234567890" }
{ "url": "https://www.tiktok.com/@bibleproject/video/7000000000000000000" }
{ "url": "https://www.instagram.com/p/ABC123/", "title": "Sunday service highlights", "image": "https://example.com/photo.jpg", "source": "Instagram · @yourchurch" }
```

- Optional fields `title`, `summary`, `image`, `author`, `source`, `added` (date) override whatever was fetched.
- **Instagram and Facebook** block automated previews, so give those posts a `title` (and ideally an `image`).
- `note` shows as an editor's note on the card. `pinned: true` puts the pick at the top of Top Stories for three days from `added` (a date keeps it until then, `"always"` for good).
- `categories` (a list of tab ids from `feeds.json`, e.g. `["holyspirit"]`) shows the pick in those tabs as well as Picks. Unknown ids are ignored with a warning. Own articles take the same field in their front matter (`categories: eschatology, pitn`).
- Search readiness: every article is checked at build time (`seoWarnings` in `scripts/lib/posts.js`): title length as shown in search (a shorter `searchTitle` may stand in for a long heading), summary length, keywords, picture, word count and subheadings; shortfalls print as ⚠ lines in the build log. `keywords`, `searchTitle` and `updated` are optional front-matter fields.
- Know Jesus, the prayer clock, testimonies and events (`scripts/lib/outreach.js`) are unlisted previews at `/drafts/<page>/`, listed at `/drafts/new-pages/`, until `pages.live` in `feeds.json` names them; `pages.languages` lists the languages of Know Jesus that are public. Events are in `events.json`: a whole day (`2027-01-15`) or a moment in GMT (`2027-02-01T17:00:00Z`). What visitors send goes to `bridge/care.js` and is read by administrators under Requests.
- An article with `draft: true` is not published, but the build renders it as an unlisted preview at `/drafts/<slug>/` (noindex, no share bar, a yellow banner, blocked in robots.txt, absent from cards, feeds and the sitemap) so the owner can read it on any device before it goes live.
- Picks never age out; remove the line to remove the card. `"enabled": false` hides one temporarily.

After each build, `dist/data/meta.json` lists every source with `ok: true/false` and an error message, so a wrong
URL or handle is easy to spot. Feed URLs and YouTube handles in the shipped config are best-effort; check the first
build's log and correct any that fail.

## The Harvest page

`/harvest/` tracks Muslims leaving Islam and coming to Christ, as far as that can honestly be counted. `harvest.json`
lists the YouTube channels that reach Muslims, a scoreboard of published survey figures (with sources and dates),
Google Trends keywords and countries, and an optional Google Form for testimonies. Each build, with the
`YOUTUBE_API_KEY` secret, `scripts/lib/harvest.js` reads the channels' subscriber counts and the newest comments under
their latest videos, and counts writers who say in the first person that they have left Islam or come to Christ.
Each person is counted once by a salted hash of their channel id; no comment text or names are stored, and the running
state lives in `dist/data/harvest.json` (cached between builds like the other data files). About 25 quota units per
channel per build. Without a key the page still renders from the last state and the scoreboard.

## Bible Quiz

`quizzes.json` holds the quizzes (id, title, description, difficulty, questions with `options` and the `answer` index, optional `ref` and `note`). The build validates them (`scripts/lib/quiz.js`), publishes `data/quizzes.json` and renders `/quiz/` from `src/quiz/index.html`; `src/quiz/quiz.js` plays a quiz with shuffled questions and options, shows the reference after each answer, keeps best scores in the browser and offers WhatsApp, X and share-sheet buttons with a link back to that quiz. The quiz of the day rotates by UTC day. The admin's Quizzes view edits quizzes in a plain text format (`Q:`, `A:` with `*` on the right answer, `Ref:`, `Note:`).

**Quiz videos.** `scripts/quiz-video.js` renders a quiz as a 1080×1920 MP4: title card, then per question a reading card, a countdown and the answer with its reference, then an end card, with a soft tick and chime (Chromium screenshots assembled by ffmpeg). The "Render quiz videos" workflow (`quiz-video.yml`, started from the admin's ▶ buttons or Actions → Run workflow) renders and commits the files to `videos/quiz/<id>.mp4`; the build copies `videos/` into the site and the quiz page shows "Watch or download the video version" for quizzes that have one. Locally: `npm i --no-save playwright && npx playwright install --with-deps chromium`, then `node scripts/quiz-video.js --quiz gospels --limit 5`.

## Pictures

Feed items often lack an image. A picture scraped from the item's own HTML is a last resort and is filtered (`firstImageFromHtml` in `scripts/lib/articles.js` skips adverts, banners, buttons, logos, avatars and tiny images by URL, class, alt text and size), and such items are marked `imageFromBody` so the page's `og:image` replaces the scraped picture when it can be fetched. The build fetches the article page's `og:image` for news and article items without one, or with only a scraped one (`scripts/lib/images.js`): results, including misses, are cached for a week in `dist/data/og-cache.json`, obvious logos are rejected, and at most `limits.pageImagesPerBuild` (default 60) pages are fetched per build so builds stay quick; `limits.pageImages: false` turns it off. Anything still without a picture, on the app, the story pages and the prerendered cards alike, shows a branded cover (source name on one of six gradients chosen by hashing the source id) rather than an empty box; social posts keep their quote style.

## Growth: sharing, digest, feeds, auto-posting, analytics

- **Share buttons** on every card (WhatsApp, X, Facebook, Telegram, email, copy link; native share sheet on touch devices). Article and story pages add **Copy post**: headline, summary and link as one text for pasting into WhatsApp channels, where typing above a link preview can lose the text. Every external story is shared as `/s/<id>/`, a **story page**: Glorious Anchor Open Graph tags (title, source, picture) so previews in WhatsApp, X and Telegram carry the brand, then on the site the headline, summary and a "Read the full story at <source>" button (inline player for podcasts), plus up to six more stories from the same section linking to their own story pages. Pages are `noindex` with a canonical link to the source, generated for the published set; a story that has aged off lands on `404.html`. The digest and auto-posts use the same links.
- **Digest on WhatsApp**: WhatsApp shows one link preview per message, so the digest page offers "Share as picture" (a tall canvas image with every story's thumbnail and headline, drawn client-side through the image proxy, which allows cross-origin drawing) and "Post story by story" (copy or share each story on its own so each post carries its own picture).
- **Daily digest** at `/digest/`: `pickDigest` chooses up to 8 items (own articles and picks from the last week first, then one item per source with per-kind caps). Written as a page, `digest/digest.txt` (WhatsApp-ready) and `digest/feed.xml` (one item per day, kept 14 days in `dist/data/digests.json`, so RSS-to-email services such as Buttondown, Mailchimp or Substack send one email a day).
- **Top-stories feed** at `/feed.xml` for feed readers and automation tools (Zapier, IFTTT, Buffer).
- **Auto-posting**: `scripts/announce.js` runs after each build and posts every new own article and pick plus up to three fresh stories to a Telegram channel (secrets `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) and/or X (`X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET`; OAuth 1.0a, free tier is enough). State lives in `dist/data/announced.json`; the first run records existing items without posting. X posts carry the item's picture (uploaded through the media API). X charges per post, so X receives only own articles and picks unless `X_STORIES_PER_RUN` adds fresh stories per build. To post one item again (to Telegram and X), run the Build workflow by hand with `repost` set to its URL, id or a title fragment (`REPOST`). Skipped when no secrets are set; `--dry-run` prints what would be posted.
- **Analytics**: set `site.goatcounter` (GoatCounter site code) or `site.cloudflareAnalytics` (token) in `feeds.json` or the admin settings; the snippet is injected into every page except the admin. Both are free and cookie-free.
- `site.xHandle` adds "via @handle" to shares and posts.
- `site.xTrendPlaces` lists the places (X "WOEID" numbers: 1 worldwide, 23424977 United States, 23424975 United Kingdom,
  23424908 Nigeria) whose trending topics are read just before a post goes to X. Up to two trends are added as hashtags,
  and only when they are faith trends or name the post's own subject (`scripts/lib/trends.js`). X bills about one cent
  per place per lookup; an empty list switches it off. Run the "X trends" workflow to see what is trending now.
- **Newsletter sign-up**: `site.newsletter` (admin → Settings → Growth) is the public sign-up page. A Buttondown address renders an inline form posting to Buttondown's embed endpoint on the front page, brand pages, digest and story pages; any other address renders a Subscribe button. The digest page shows a confirmation notice when opened with `?subscribed=1` or `?confirmed=1` (set those as Buttondown's redirects) and has a "Copy for email" button that yields Markdown for the newsletter editor, for sending by hand on Buttondown's free plan.

## Deployment

The workflow in `.github/workflows/build.yml` builds on every push to `main`, hourly on a schedule, and on demand.

1. In the repository settings, open **Pages** and set **Source** to **GitHub Actions**.
2. Push to `main` (or run the workflow manually). The site appears at `https://<user>.github.io/GloriousAnchor.com/`.
3. Custom domain (`src/CNAME` already contains `gloriousanchor.com`): at the registrar, add four `A` records for `@`
   pointing to 185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153, and a `CNAME` record for `www`
   pointing to `efosa5921-ai.github.io`. Then in **Settings → Pages → Custom domain** enter `gloriousanchor.com`, save,
   wait for the DNS check to pass and tick **Enforce HTTPS**.

## Project layout

```
feeds.json              sources, categories, feed-server settings and limits
picks.json              hand-picked single links (articles, posts, videos)
churches.json           your church directory (shown in the church finder)
articles/               your own articles in Markdown (published at /articles/<name>/)
server/                 optional self-hosted feed server for X, Instagram, TikTok, Facebook (Docker)
scripts/build.js        resolve + fetch + normalise + write dist/
scripts/lib/sources.js  turns a source entry into a feed URL (YouTube, Reddit, Bluesky, Mastodon)
scripts/lib/articles.js pure helpers for normalising and de-duplicating items (tested)
scripts/lib/picks.js    unfurls a single URL into a card via Open Graph or oEmbed (tested)
scripts/lib/seo.js      sitemap, JSON-LD structured data, pre-rendered cards, meta tags (tested)
scripts/serve.js        tiny local preview server
scripts/probe.js        diagnostic: fetch a URL or @youtubehandle and show what came back (also as the "Probe a feed" Actions workflow)
src/                    static frontend (copied to dist/ as-is); sw.js is the service worker; article.html is the article template
src/admin/              the admin page (edits the repository through GitHub's API with your token)
src/members/            the members' area's browser code and Firebase's browser files (see "Members' area")
bridge/                 the Prayer Room bridge and the prayer altar, for Cloudflare Workers (see "The Prayer Room")
firestore.rules         who may read and write members' data; published by the "Members area" workflow
test/                   unit tests and feed fixtures for offline builds
```

## Content and attribution

Glorious Anchor links out to the original publishers, channels and posts. Headlines, summaries and thumbnails belong
to their creators and are shown only as provided in their public feeds, with a prominent link back to the source. If
you publish a feed and would prefer not to be included, remove the entry from `feeds.json` or open an issue.
