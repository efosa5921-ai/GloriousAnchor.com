/**
 * Four pages for everybody: Know Jesus (in several languages), the public prayer clock, testimonies and events.
 *
 * Each is an unlisted preview at /drafts/<page>/ until its name is in `pages.live` in feeds.json; then it moves to
 * /<page>/ and is linked from the footer, the sitemap and llms.txt. A language of Know Jesus goes public when its code is
 * in `pages.languages`. What visitors send goes to the bridge (bridge/care.js); src/outreach.js runs in the browser.
 */
import { KNOW_JESUS } from './know-jesus-text.js';
import { prayerRoomBridge, membersOpen } from './members.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const base = (site) => String(site.url || '').replace(/\/+$/, '');
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
export const PAGES = [['know-jesus', 'Know Jesus'], ['prayer-clock', 'Prayer clock'], ['testimonies', 'Testimonies'], ['events', 'Events']];
export const isLive = (site, page) => Boolean(site.pages?.live?.includes(page));
export const livePages = (site) => PAGES.filter(([id]) => isLive(site, id));
const at = (site, page) => `${isLive(site, page) ? '' : 'drafts/'}${page}`;
const openLanguages = (site) => ['en', ...Object.keys(KNOW_JESUS).filter((k) => k !== 'en' && (site.pages?.languages || []).includes(k))];

function shell(site, { page, sub = '', lang = 'en', title, description, links = '', body, data = null, alternates = '', draft = !isLive(site, page), note = '' }) {
  const b = base(site); const here = `${draft ? 'drafts/' : ''}${page}${sub}`;
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">${draft ? '\n  <meta name="robots" content="noindex, nofollow">' : ''}
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0b1f3a">
  <link rel="canonical" href="${esc(b)}/${here}/">${alternates}
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(b)}/assets/social.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:url" content="${esc(b)}/${here}/">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/assets/anchor.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
</head>
<body class="article-page about-page reach">
  <header class="masthead"><div class="wrap masthead__row">
    <a class="brand" href="/" aria-label="${esc(site.name)} home"><svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><use href="/assets/anchor.svg#anchor"/></svg><span class="brand__name">${esc(site.name)}</span></a>
    <nav class="masthead__tools article-nav">${links}</nav>
  </div></header>
${draft ? `  <p class="reach__draft" lang="en">Preview. Not public yet. ${note}<a href="/drafts/new-pages/">All previews</a></p>\n` : ''}  <main class="wrap about">
${body}
  </main>
  <footer class="footer"><div class="wrap footer__row"><div>
    <p class="footer__verse" lang="en">${esc(site.verse || '')}</p>
    <p lang="en"><strong>${esc(site.name)}</strong> · <a href="/">Headlines</a> · <a href="/about/">About us</a> · <a href="/pray/">Prayer times</a>${livePages(site).filter(([id]) => id !== page).map(([id, name]) => ` · <a href="/${id}/">${name}</a>`).join('')} · <a href="/privacy/#visitors">Privacy</a></p>
  </div></div></footer>${data ? `\n  <script>window.REACH=${json(data)};</script>\n  <script src="/outreach.js" defer></script>` : ''}
</body>
</html>
`;
}

const hidden = '<div class="reach__trap" aria-hidden="true"><label>Website <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>';
const verse = (v, bible) => `<blockquote class="reach__verse"><p>${esc(v[1])}</p><cite>${esc(v[0])}</cite></blockquote>`;

export function renderKnowJesus(site, lang = 'en', { draft = !isLive(site, 'know-jesus') || !openLanguages(site).includes(lang) } = {}) {
  const t = KNOW_JESUS[lang]; const root = draft ? '/drafts/know-jesus/' : '/know-jesus/';
  const all = draft ? Object.keys(KNOW_JESUS) : openLanguages(site); const to = (k) => `${root}${k === 'en' ? '' : `${k}/`}`;
  const proof = [['love'], ['sin', 'wages'], ['christ'], ['confess', 'cleanse']];
  const body = `    <section class="reach__hero">
      <p class="reach__kicker">${esc(t.kicker)}</p>
      <h1>${esc(t.h1)}</h1>
      <p>${esc(t.lead)}</p>
    </section>
${all.length > 1 ? `    <nav class="reach__langs" aria-label="Languages">${all.map((k) => `<a href="${to(k)}" lang="${k}" hreflang="${k}"${k === lang ? ' aria-current="page"' : ''}>${esc(KNOW_JESUS[k].name)}</a>`).join('')}</nav>\n` : ''}    <ol class="reach__steps">
${t.steps.map(([h, p], i) => `      <li><h2>${esc(h)}</h2><p>${esc(p)}</p>${proof[i].map((k) => verse(t.verses[k])).join('')}</li>`).join('\n')}
    </ol>
    <section class="reach__prayer" id="prayer">
      <h2>${esc(t.prayH)}</h2>
      <p>${esc(t.prayP)}</p>
      <div class="reach__words">${t.prayer.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
      <a class="btn reach__gold" href="#tell" id="prayed">${esc(t.prayed)}</a>
    </section>
    <section class="about__section">
      <h2>${esc(t.nextH)}</h2>
      <p>${esc(t.nextP)}</p>
      ${verse(t.verses.fresh)}
      <ol class="reach__next">${t.next.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      <p class="reach__row"><a class="btn btn--ghost" href="/church-finder/">${esc(t.church)}</a> <a class="btn btn--ghost" href="/pray/">${esc(t.pray)}</a></p>
    </section>
    <section class="about__section" id="plan">
      <h2>${esc(t.planH)}</h2>
      <p>${esc(t.planP)}</p>
      <ol class="reach__plan" id="planList">${Array.from({ length: 21 }, (_, i) => i + 1).map((n) => `<li><input type="checkbox" data-day="${n}" aria-label="${esc(`${t.day} ${n}: ${t.done}`)}"><a href="https://ebible.org/${t.read}/JHN${String(n).padStart(2, '0')}.htm" target="_blank" rel="noopener"><span>${esc(t.day)} ${n}</span> ${esc(t.chapter)} ${n}</a></li>`).join('')}</ol>
    </section>
    <section class="about__section" id="tell">
      <h2>${esc(t.formH)}</h2>
      <p>${esc(t.formP)}</p>
      <form class="reach__form" id="careForm" novalidate>
        <label for="fKind">${esc(t.kind)}</label>
        <select id="fKind" name="kind"><option value="prayer">${esc(t.prayerAsk)}</option><option value="decision">${esc(t.decision)}</option></select>
        <label for="fName">${esc(t.first)}</label>
        <input id="fName" name="name" type="text" maxlength="60" autocomplete="given-name" required>
        <label for="fCountry">${esc(t.country)} <span>(${esc(t.optional)})</span></label>
        <input id="fCountry" name="country" type="text" maxlength="60" autocomplete="country-name">
        <label for="fContact">${esc(t.contact)} <span>(${esc(t.optional)})</span></label>
        <input id="fContact" name="contact" type="text" maxlength="120" aria-describedby="fHelp">
        <p class="about__small" id="fHelp">${esc(t.contactHelp)}</p>
        <label for="fText">${esc(t.text)}</label>
        <textarea id="fText" name="text" rows="4" maxlength="1000"></textarea>
        ${hidden}
        <label class="reach__check"><input type="checkbox" name="agree"> <span>${esc(t.agree)} <a href="/privacy/#visitors" target="_blank" rel="noopener">${esc(t.privacy)}</a></span></label>
        <button class="btn" type="submit">${esc(t.send)}</button>
        <p class="reach__say" role="status"></p>
        <p class="about__small">${esc(t.danger)}</p>
      </form>
    </section>
    <p class="about__small reach__bible">${esc(t.bible)}</p>`;
  const say = Object.fromEntries(['sending', 'send', 'thanksDecision', 'thanksPrayer', 'fail', 'needName', 'needText', 'needAgree'].map((k) => [k, t[k]]));
  const alternates = draft ? '' : all.map((k) => `\n  <link rel="alternate" hreflang="${k}" href="${esc(base(site))}${to(k)}">`).join('');
  return shell(site, { page: 'know-jesus', sub: lang === 'en' ? '' : `/${lang}`, lang, draft, title: t.title, description: t.description, alternates, body, note: lang === 'en' ? '' : 'A fluent speaker should read it first. ', data: { bridge: prayerRoomBridge(site), page: 'know', say } });
}

export function renderPrayerClock(site) {
  const body = `    <section class="clock" id="clock">
      <p class="digest__kicker">GAIN prayer altar</p>
      <h1>Prayer, day and night</h1>
      <p class="clock__lead">Our aim is that prayer never stops, 24 hours a day, until the Lord returns. Gold shows the hours somebody has promised to pray. The rest are waiting for someone.</p>
      <div class="clock__card">
        <svg class="clock__face" id="clockFace" viewBox="0 0 320 320" role="img" aria-label="Today's hours of prayer"></svg>
        <div class="clock__words"><p class="clock__now" id="clockNow">Loading the hours…</p><p id="clockToday"></p><p class="clock__zone" id="clockZone"></p></div>
      </div>
      <p class="clock__key"><span class="is-kept"></span> Somebody has promised to pray <span></span> Nobody yet</p>
    </section>
    <section class="about__section">
      <h2>The next seven days</h2>
      <div class="clock__week" id="clockWeek"></div>
      <noscript><p>This page needs JavaScript to show the hours on your own clock.</p></noscript>
    </section>
    <section class="about__section">
      <h2>Will you take an hour that is empty?</h2>
      <p>Members choose a prayer time they can keep every week, and we remind them before it begins. Anybody may also come in and pray at any time.</p>
      <p class="reach__row">${membersOpen(site) ? '<a class="btn reach__gold" href="/members/#altar">Choose a prayer time</a> ' : ''}<a class="btn btn--ghost" href="/about/">About GAIN</a></p>
    </section>`;
  return shell(site, { page: 'prayer-clock', title: 'Prayer clock: GAIN\'s 24-hour prayer watch in your time', description: 'See which hours of the day and night are covered in prayer this week, on your own clock, and take one that is still empty.', links: membersOpen(site) ? '<a href="/members/">Members</a>' : '', body, data: { bridge: prayerRoomBridge(site), page: 'clock' } });
}

export function renderTestimonies(site) {
  const body = `    <section class="reach__top">
      <p class="digest__kicker">Testimonies</p>
      <h1>What God has done</h1>
      <blockquote class="reach__verse"><p>And they overcame him by the blood of the Lamb, and by the word of their testimony; and they loved not their lives unto the death.</p><cite>Revelation 12:11</cite></blockquote>
      <p><a class="btn reach__gold" href="#tell">Share your testimony</a></p>
    </section>
    <div class="reach__stories" id="stories" aria-live="polite"><p class="reach__empty">Loading…</p></div>
    <section class="about__section" id="tell">
      <h2>Share your testimony</h2>
      <p>Healing, salvation, a prayer answered: tell it in your own words. We read every testimony before it appears here.</p>
      <form class="reach__form" id="careForm" novalidate>
        <input type="hidden" name="kind" value="testimony">
        <label for="fText">What did God do for you?</label>
        <textarea id="fText" name="text" rows="8" maxlength="3000" required aria-describedby="fTextHelp"></textarea>
        <p class="about__small" id="fTextHelp">Please leave out other people's full names and private details, and never stop a medicine without your doctor.</p>
        <label for="fName">Your first name</label>
        <input id="fName" name="name" type="text" maxlength="60" autocomplete="given-name" required>
        <label for="fCountry">Your country <span>(if you like)</span></label>
        <input id="fCountry" name="country" type="text" maxlength="60" autocomplete="country-name">
        <label class="reach__check"><input type="checkbox" name="anon"> <span>Do not show my name. Write "A believer" instead.</span></label>
        <label for="fContact">Your email or WhatsApp number <span>(if you like)</span></label>
        <input id="fContact" name="contact" type="text" maxlength="120" aria-describedby="fHelp">
        <p class="about__small" id="fHelp">Never shown on the page. It is only so that we can ask you something.</p>
        ${hidden}
        <label class="reach__check"><input type="checkbox" name="agree"> <span>This is true. I am 13 or older, and I agree that GAIN may show it on this page for anybody to read. I can ask for it to be taken down at any time. <a href="/privacy/#visitors" target="_blank" rel="noopener">Privacy notice</a></span></label>
        <button class="btn" type="submit">Send my testimony</button>
        <p class="reach__say" role="status"></p>
      </form>
    </section>`;
  return shell(site, { page: 'testimonies', title: 'Christian testimonies: what God has done', description: 'True stories of salvation, healing and answered prayer, sent in by believers and read by us before they appear. Share yours.', body, data: { bridge: prayerRoomBridge(site), page: 'testimonies', say: { sending: 'Sending…', send: 'Send my testimony', thanksTestimony: 'Thank you. To God be the glory. It will appear here once we have read it.', fail: 'We could not send that. Please check your connection and try again.', needName: 'Please write your first name.', needText: 'Please write your testimony.', needAgree: 'Please tick the box first.' } } });
}

// ---- events -------------------------------------------------------------------------------------------------------

const DATE = /^\d{4}-\d\d-\d\d$/; const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/;
/** The events worth keeping: each with an id, a title and a real start, either a whole day or a moment in GMT. */
export function validateEvents(list, warn = () => {}) {
  return (Array.isArray(list) ? list : []).filter((e) => {
    const ok = e && /^[a-z0-9-]{3,60}$/.test(e.id || '') && e.title && [e.start, ...(e.end ? [e.end] : [])].every((d) => (DATE.test(d) || TIME.test(d)) && !Number.isNaN(+new Date(d)) && DATE.test(d) === DATE.test(e.start)) && (!e.end || e.end >= e.start) && (e.links || []).every((l) => Array.isArray(l) && l[0] && /^(https:\/\/|\/)/.test(l[1]));
    if (!ok) warn(`event left out: ${e?.id || e?.title || 'no name'}`); return ok;
  }).sort((a, b) => a.start.localeCompare(b.start));
}
/** When it is over: a whole day lasts until it has ended everywhere on earth. */
export const eventEnd = (e) => (DATE.test(e.start) ? +new Date(e.end || e.start) + 36 * 3600e3 : +new Date(e.end || +new Date(e.start) + 3600e3));
const plus = (d, days) => new Date(+new Date(d) + days * 864e5).toISOString().slice(0, 10);
const bare = (d) => d.replace(/[-:]/g, '').replace(/\.\d+/, '');
const span = (e) => (DATE.test(e.start) ? [bare(e.start), bare(plus(e.end || e.start, 1))] : [bare(new Date(e.start).toISOString()), bare(new Date(eventEnd(e)).toISOString())]);
const whole = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export function eventIcs(e, site, now = new Date()) {
  const t = (s) => String(s).replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'); const [a, z] = span(e); const day = DATE.test(e.start) ? ';VALUE=DATE' : '';
  const fold = (line) => { const out = []; let part = ''; for (const c of line) { if (new TextEncoder().encode(part + c).length > 73) { out.push(part); part = ' '; } part += c; } return [...out, part].join('\r\n'); };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Glorious Anchor//Events//EN', 'BEGIN:VEVENT', `UID:${e.id}@gloriousanchor.com`, `DTSTAMP:${bare(now.toISOString())}`, `DTSTART${day}:${a}`, `DTEND${day}:${z}`, `SUMMARY:${t(e.title)}`, `DESCRIPTION:${t(e.text || '')}`, ...(e.place ? [`LOCATION:${t(e.place)}`] : []), `URL:${base(site)}/${at(site, 'events')}/#${e.id}`, 'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
export function renderEvents(site, events, now = new Date()) {
  const coming = events.filter((e) => eventEnd(e) > +now);
  const card = (e) => {
    const [a, z] = span(e); const day = DATE.test(e.start); const d = new Date(e.start);
    const google = `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${a}/${z}`, details: e.text || '', ...(e.place ? { location: e.place } : {}) })}`;
    return `      <article class="event" id="${esc(e.id)}" data-end="${new Date(eventEnd(e)).toISOString()}">
        <p class="event__date" aria-hidden="true"${day ? '' : ` data-at="${esc(e.start)}"`}><span>${d.getUTCDate()}</span>${d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}</p>
        <div><h2>${esc(e.title)}</h2>
          <p class="event__when">${day ? `<time datetime="${esc(e.start)}">${whole(e.start)}</time>${e.end && e.end !== e.start ? ` to <time datetime="${esc(e.end)}">${whole(e.end)}</time>` : ''}` : `<time datetime="${esc(e.start)}" data-local>${whole(e.start)}, ${d.toISOString().slice(11, 16)} GMT</time>`}${e.place ? ` · ${esc(e.place)}` : ''} <span class="event__in"${day ? ` data-day="${esc(e.start)}"` : ''}></span></p>
          <p>${esc(e.text)}</p>
          <p class="event__links">${(e.links || []).map(([n, u]) => `<a href="${esc(u)}">${esc(n)}</a>`).join(' ')}</p>
          <p class="event__add">Add to my calendar: <a href="${esc(e.id)}.ics">iPhone or computer</a> <a href="${esc(google)}" target="_blank" rel="noopener">Google Calendar</a></p></div>
      </article>`;
  };
  const body = `    <section class="reach__top">
      <p class="digest__kicker">Events</p>
      <h1>Days to pray and gather</h1>
      <p>Times are shown on your own clock.</p>
    </section>
    <div class="events" id="events">
${coming.map(card).join('\n')}
    </div>
    <p class="reach__empty" id="noEvents"${coming.length ? ' hidden' : ''}>Nothing is planned just now. Please look again soon.</p>
    <section class="about__section"><h2>Prayer every week</h2><p>You do not need to wait for an event. We pray together every week.</p><p class="reach__row"><a class="btn btn--ghost" href="/pray/">See the prayer times</a></p></section>`;
  return shell(site, { page: 'events', title: 'Events and days of prayer', description: 'Coming days of prayer and gatherings from Glorious Anchor International Network, on your own clock, with a button to add each one to your calendar.', body, data: { page: 'events' } });
}

/** One page that lists whatever is still a preview. */
export function renderPreviews(site) {
  const wait = PAGES.filter(([id]) => !isLive(site, id)); const langs = Object.keys(KNOW_JESUS).filter((k) => k !== 'en' && !(isLive(site, 'know-jesus') && openLanguages(site).includes(k)));
  const body = `    <section class="reach__top"><p class="digest__kicker">For the owner</p><h1>New pages to read</h1><p>These pages are not public yet. Nothing links to them, and search engines are told to leave them alone. Anyone who has the link can open them.</p></section>
    <ul class="about__list">${wait.map(([id, name]) => `<li class="about__item"><a href="/drafts/${id}/">${name}</a></li>`).join('')}</ul>
    <section class="about__section"><h2>Know Jesus in other languages</h2><p>Each needs a fluent speaker to read it before it goes public.</p><ul class="about__list">${langs.map((k) => `<li class="about__item"><a href="/drafts/know-jesus/${k}/" lang="${k}">${esc(KNOW_JESUS[k].name)}</a></li>`).join('')}</ul></section>`;
  return shell(site, { page: 'new-pages', draft: true, title: 'New pages to read', description: 'Previews for the owner.', body });
}

/** Every file these pages need: [path in dist, contents]. */
export function outreachFiles(site, events, now = new Date()) {
  const files = [['drafts/new-pages/index.html', renderPreviews(site)]]; const live = openLanguages(site);
  for (const k of Object.keys(KNOW_JESUS)) {
    const open = isLive(site, 'know-jesus') && live.includes(k);
    files.push([`${open ? '' : 'drafts/'}know-jesus/${k === 'en' ? '' : `${k}/`}index.html`, renderKnowJesus(site, k)]);
  }
  files.push([`${at(site, 'prayer-clock')}/index.html`, renderPrayerClock(site)], [`${at(site, 'testimonies')}/index.html`, renderTestimonies(site)], [`${at(site, 'events')}/index.html`, renderEvents(site, events, now)]);
  for (const e of events.filter((x) => eventEnd(x) > +now)) files.push([`${at(site, 'events')}/${e.id}.ics`, eventIcs(e, site, now)]);
  return files;
}
export const outreachUrls = (site) => livePages(site).flatMap(([id]) => (id === 'know-jesus' ? openLanguages(site).map((k) => `/know-jesus/${k === 'en' ? '' : `${k}/`}`) : [`/${id}/`]));
export const privacyForVisitors = (short, mail) => `      <h2 id="visitors">If you write to us without signing in</h2>
      <p>If you ask for prayer or tell us that you have given your life to Jesus, we keep what you write, your first name, and your country and contact details if you give them. Only the administrators of ${short} see it. They use it to pray and, if you left contact details, to reply. A message may say something about your health, family or faith, so please write only what you are content for them to read. We delete it thirty days after it has been dealt with, and after sixty days in any case.</p>
      <p>If you send a testimony, an administrator reads it first. If it is approved, your words, your country if you gave it, and your first name unless you asked us not to show it, appear on the testimonies page for anybody to read. Your contact details are never shown. It stays until you ask us to take it down.</p>
      <p>To stop misuse, we count how many messages come from one internet connection in a day. We keep only a scrambled mark for this, not the address itself, and it means nothing the next day. These messages are kept with Google Firebase and pass through our program on Cloudflare. To have yours removed, write to ${mail}.</p>

`;
