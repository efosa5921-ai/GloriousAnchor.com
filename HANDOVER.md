# Where the work stands

One chat works on this project at a time. This file is how it knows what exists, so nothing is built twice. Read it
first, with `CLAUDE.md` (rules) and `README.md` (how everything works), and keep it up to date when something changes.
The owner's own tasks are in GitHub issue #2. This repository is public: no names of members, addresses, keys, meeting
numbers or private plans in this file.

_Last updated 1 January 2027._

## Already built. Do not build these again

| Part | State | Where |
|---|---|---|
| News site, articles, church finder, quizzes, digest | Live, refreshed every hour | `scripts/build.js`, `src/` |
| Members' sign-in, profiles, group links | Live, open to all | `src/members/members.js`, `scripts/lib/members.js` |
| **Prayer altar**: members choose, change and swap weekly prayer times, for the weekdays, the weekend or single days, and for one hour, two or the whole three-hour watch; "Your prayer times" on every tab; pastors lead each one and can be let in first to offer; waiting lists; "I will miss the next one" | Live, open to every member since 1 January 2027 | `bridge/altar.js`, `src/members/altar.js` |
| Prayer requests, notices, 31-day prayer guide, phone and email reminders, empty-room alert, own prayer record | Live, open to every member since 1 January 2027 | the same files |
| **Register**: for the people an administrator puts on it, each prayer time present, late, absent or excused; corrections, rules, monthly download. Everybody else simply prays and is never marked | Live; only administrators see it | `bridge/register.js`, `src/members/altar.js` |
| **All times at a glance**: one table for administrators of every watch, weekdays and weekend side by side, with the leader, the partner, their hours, who is waiting to be confirmed and what is free, in the viewer's own time, GMT and WAT | Live; only administrators see it | `drawGlance()` in `src/members/altar.js` |
| **Allowances**: the register worked out in units, in two payments a month (1st to 15th, 16th to the end), each with approval and download. Amounts are kept in the database only, never in this repository | Live; only administrators see it | `bridge/allowances.js`, `src/members/altar.js` |
| Zoom Prayer Room: personal links, attendance (in, out, time in the room) | Live, open to every member since 1 January 2027 (`"preview": true` under `prayerRoom` in `feeds.json` would hide it again) | `bridge/worker.js` |
| **Four new public pages** (1 January 2027): Know Jesus with a form for visitors, the 24-hour prayer clock, testimonies, events | **All four are live in English since 1 January 2027**, at the owner's word. The six other languages of Know Jesus are still unlisted previews at `/drafts/new-pages/` | `scripts/lib/outreach.js`, `scripts/lib/know-jesus-text.js`, `src/outreach.js`, `bridge/care.js`, `events.json` |
| Android app | Internal test live; closed test approved and live since 28 December; tester group approved 30 December. New store name chosen 31 December, `GAIN: Christian News & Prayer`: sent for review the same day with a short description that gives the full name | `android/`, `.github/workflows/android.yml` |
| iPhone app | Not started | |

## Articles, films and posts

- **Articles**: `articles/*.md`, 39 on 30 December 2026, pictures in `articles/images/`. 37 are published. Two are drafts
  waiting for the owner to say "publish": Operation GAIN, and the Europe unrest article (Matthew 24:21).
- **Writers' pages**: `writers.json`. **What's new**: `CHANGELOG.md`. **Bible quizzes**: `quizzes.json`.
- **Films**: `videos/articles/` has "FESTAC 77 at fifty" and "Nigeria: The Lease" with their posters and YouTube text;
  `video-scripts/` has the scripts and shot list. The Facebook cut and the vertical teaser of "The Lease" (24 December)
  are too large for here. They are on the owner's MacBook Air, in `Documents/gloriousanchor/Videos/` (outside this
  repository): `nigeria-the-lease-facebook_2.mp4` (7 min 36 s, wide) and `nigeria-the-lease-teaser-vertical_2.mp4`
  (43 s, upright). Do not make them again.
- **Threads for X**: `threads/`. **Cover art made by the workflow**: the `cover-art` branch.
- **Dates to keep**: 15 January 2027, republish the FESTAC 77 article with an update, then a countdown each day to
  12 February 2027. A reminder for 15 January, 9am New York time, is in the owner's Google Calendar.
- **Automatic**: the site rebuilds every hour; new articles are announced once to Telegram and X; posts X refuses wait in a
  queue. Nothing on the site depends on a chat staying open.
- **Looking at the live site from a place that cannot reach it**: run the "Probe a feed" workflow with the address.

## Next, in order

1. **Done 30 December:** `firestore.rules` published in Firebase with the altar's section, and the "Prayer Room bridge"
   log confirms it. Publish again whenever that file changes, then run the workflow and read its log.
2. **Try the altar live** as an administrator. Settings saved 31 December: 3-hour watches (56 a week), 20 places, 5
   watches a member (a weekday team needs 5). By the owner's choice they start at 02:00, 05:00, 08:00 ... GMT, which is
   12, 3, 6 and 9 in New York (in winter) and in Nigeria. The owner wants one set of people for Monday to Friday and another for
   Saturday and Sunday. Still to do: name the leaders with the owner (or press "Open to pastors first", when they say so), and try reminders on a real phone.
   People who serve choose their own role and watch with a private link, and an administrator confirms each one
   ("Waiting for you to confirm" on the altar).
3. **Prayer Room test** by the owner: join from the members' page on a device where Zoom is not signed in as the host,
   stay three minutes (put out or not?), leave, reopen the same Zoom link without pressing Join (refused or not?). Then
   run the "Prayer Room bridge" workflow and read the log. If switching a link off puts people out, set `LINK_OFF` to
   `"on-leave"` in `bridge/wrangler.toml`.
   The leader on duty can show the room's Zoom host key on the members' page during their own watch, claim host and mute
   people (the owner's choice; the room is on the ministry's Zoom account). "Request permission to unmute" is on "for now" (owner,
   31 Dec 2026), so hosts can unmute those who agreed. Still to try with a real leader: claiming
   host, and handing over from one leader to the next.
4. **Data safety form** in Google Play: sent to Google with the owner's yes on 31 December 2026 (watches, prayer requests,
   reminder addresses, Prayer Room attendance). Published the same day; nothing is waiting for review.
5. **Done 1 January 2027: opened to members.** The founder registered with the private link and the owner confirmed him, so the altar,
   prayer requests, the daily guide and the Prayer Room were opened the same day. A new private link
   was made the same day, so the founder's no longer works. Order of invitations (owner): the leader of the pastors first (weekdays),
   then the pastors and heads of ministries, who lead the watches, then the others.
   **Reminders.** Everybody with a prayer time sees a box at the top offering a reminder on their phone (a calendar file on iPhone),
   and has two switches under Prayer altar: phone, and email. Email (`bridge/mail.js`) is on for everybody until they turn it
   off. **Live since 1 January 2027**: the secret `RESEND_API_KEY` is set (a key that can only send) and `mail.gloriousanchor.com`
   is verified in Resend (free plan: 100 emails a day, 3,000 a month; move to the paid plan before about 100 people a day have a
   prayer time). Its three DNS records (TXT `resend._domainkey.mail`, CNAME `send.mail` and `rsend.mail`) are in ResellerClub, where the
   domain is managed; do not remove them. The test email arrived in the owner's inbox. Sign-in emails are Firebase's own and cannot carry these.
   **Sharing pictures** (new 1 January 2027): `src/assets/social.jpg` and `social-members.jpg`, drawn by `scripts/social-cards.html`. The owner chose
   the flat logo over a storm sea and turned down the sunrise, so keep the anchor exactly as in `anchor.svg`.
   **To publish a new page**: add its name to `pages.live` in `feeds.json` (`know-jesus`, `prayer-clock`, `testimonies`, `events`). It moves from
   `/drafts/` to its own address and is linked from the footer, sitemap and llms.txt; Know Jesus also gets a strip on the front page. The French, Spanish, Portuguese,
   Yoruba, Igbo and Hausa versions are drafts by Claude: add a code to `pages.languages` only after a fluent speaker has read it. The verses are
   copied exactly from free-to-use Bibles; never translate one by hand. Then do the CHANGELOG and the welcome article, and check that the Google Play Data safety
   form still covers what visitors send. On 1 January 2027 "Political or religious beliefs" (collected, optional, app functionality, not shared) was added to that form and, with the owner's yes, submitted to Google for review. Both live forms were tried with test messages the same day and arrived. What visitors send is under Requests, "From visitors", for administrators only; info@ gets an email that says only that somebody has written.
   **Site refused on a Nigerian mobile phone** (reported 1 January 2027, `ERR_CONNECTION_REFUSED` and `ERR_FAILED` on mobile data): DNS is right everywhere
   asked, all four GitHub Pages addresses answer, also from hosting networks in Lagos, and the offline code leaves `/members/` alone. Mobile networks
   themselves were not tested. Others report the same for single sites on Glo, MTN and Airtel, with no confirmed cause. First find out which network it is and
   whether Wi-Fi or another network works. If it is the network, a second address on another host is the lasting answer to look at.
6. **Android closed test**: the tester group is approved, so send testers the join link. 12 testers must join and stay
   for 14 days in a row, then apply for production.
7. **iPhone app.** Apple often refuses apps that only show a website, so plan what it offers beyond that.

## Checked from end to end, 31 December 2026

The members' area and the bridge were gone through for faults, and what was found was put right: see the tests in
`test/faults.test.js` and `test/clocks.test.js`. Known limits: when Zoom loses a "left" message, that one watch may show the person as present
to its end (the record is closed after twelve hours, and a longer stay is marked as not certain). Not yet tried by
real people: claiming host and handing over, and reminders on a phone.

The same evening every button on every page was pressed by a script at phone size, and every page measured for size of buttons, contrast,
overflow and names. Pressed and busy looks are in `src/styles.css` ("Pressing things"), `working()` in `src/members/members.js`. Pages name
their stylesheet as `site.css?v=…` (made by the build from `styles.css`) so that a returning visitor never gets a new page in old styles.

Our robot gives its own name, `GloriousAnchorBot/1.0 (+https://gloriousanchor.com/about/)`, never a browser's.
Sources that refuse our robot (31 December): we do not go round the block. WORLD and Prophecy Watchers come in through their open podcasts
(The Endtime Show was added too; Endtime's own site opened once the robot gave its name). Desiring God only needed
its real feed address. Evangelical Focus has one too, but refuses GitHub's servers. Permission was asked of Evangelical
Focus and Baptist Press by email on 31 December; replies go to the owner's own inbox. Premier and Harbingers Daily take messages only through
the form on their sites, which has a robot check, so the owner sends those.

## Decisions already made by the owner

- Prayer never stops: the aim is 24 hours a day, seven days a week, led by pastors.
- A member keeps weekday watches or weekend watches, never both. Anybody may still come in to pray at any time.
- **Invited people must never need the owner's help.** The invitation shows three steps with everything else on the page put away; under "The private link" an administrator can make it for one role and for weekdays or the weekend only, and copy a ready message. Keep it this simple. Somebody whose sign-in email opens in another browser is asked to paste the link there.
- The Prayer times page (6pm to 6am in Lagos) is the public WhatsApp hours, not the watches. People with a watch, or choosing one, see no link to it in the members' area.
- There is one founder, one international president, one leader of the pastors, one treasurer, one evangelism leader and one media leader in the whole organization. A role can be marked so ("Only one person in the whole organization"); the president's is not on the invitation's list.
- Allowances are given twice a month (decided 2 January 2027): the 1st to the 15th, approved from the 16th, and the 16th to the end, approved from the 1st of the next month. The first must be approved before the second.
- Everyone who receives an allowance belongs to one prayer watch, and to one only; they cannot take another. Those who only come to pray are free.
- Only the leader of a watch keeps all three hours. Everybody else, the partners included, chooses one hour, two or three (owner, 2 January 2027; `bridge/hours.js`). Two partners may share a watch when their hours do not meet. An allowance that follows attendance goes with the hours: one hour of three is a third. The owner confirmed this for everybody except the leaders of watches on 2 January 2027 (`worth()` in `bridge/claims.js`). Hours without a partner stay open for another. The leader is told when a partner is confirmed for their watch and sees them marked "Prayer partner"; never their role, units or contact details. A prayer time is worth what was agreed on the day it was kept: when an administrator confirms somebody on other days, hours or in another role, the earlier terms stay with them (`was` in `bridge/allowances.js`). Units typed by hand are a correction and count for everything not yet approved. What is always given begins with the payment in whose days somebody began to serve.
- First name and last name are both required. Every group link is for every member (`membersApproval: false`).
- "To confirm" on the altar page refreshes itself every minute while the page is open, and on coming back to it (2 January
  2027). Administrators are not yet told by email or phone when somebody asks.
- The treasurer, evangelism leader and media leader are also the prayer partners of the watches they choose (owner, 2 January
  2027): each fills the partner's one place there. On a role this is the box "Takes the prayer partner's place".
- A feed item that cannot be read is left out with a ⚠ line; it no longer stops the whole build (it did on 2 January 2027).
- Members get their Zoom link only from the Join button. 100 people in the room is enough for now.
- The Prayer Room stays open to every member at any hour, whichever watch they belong to (owner, 2 January 2027). Only a
  person's own watch counts in the register. Do not limit the Join button to a member's watch.
- The Prayer Room is on the ministry's Zoom account (licensed, up to 100 people), not on anybody's personal one.
- Prayer times are shown in each visitor's own time zone, and kept in GMT. Since 1 January 2027 GMT stands beside the visitor's own time on the altar, the invitation form and the reminder emails. The owner looked at starting the watches at 00:00 GMT and decided to keep 02:00, 05:00, 08:00 ..., so that nobody's chosen time moves.
- Header icons stay as icons. Articles are about the event, not about what somebody else's post got wrong.
- Never publish a writer's date of birth or home address. The site is not presented as belonging to one country.
- No Russian map services. Never get around a site's checks for robots.
- The owner reads every new article before it is published, and says when paid or public posts go out.
