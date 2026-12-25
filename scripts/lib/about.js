/**
 * The About us page (/about/): who Glorious Anchor International Network is, every place to follow it,
 * how to reach it, and the mission document to download. Everything shown comes from the "site" block of
 * feeds.json, so a handle or contact detail added in the admin appears here without a code change.
 */

import { base, subscribeHtml } from './seo.js';
import { membersOpen } from './members.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bare = (url) => String(url || '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
const handle = (h) => String(h || '').trim().replace(/^@/, '');
/** "@name" from a profile link such as https://www.youtube.com/@name or https://t.me/name; '' when there is none. */
const handleFrom = (url) => { const m = String(url || '').match(/\/@?([\w.-]+)\/?$/); return m ? `@${m[1]}` : ''; };
/** A handle or a full link, for the accounts the admin lets the owner give either way. */
const profile = (value, prefix) => { const v = String(value || '').trim(); return /^https?:\/\//i.test(v) ? v : `${prefix}${handle(v)}`; };

/** Minutes a time zone is ahead of UTC at a given moment (so daylight-saving changes are followed). */
function zoneOffset(timeZone, at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at.getTime()) / 60000);
}
/** "18:00" → "6pm", "12:00" → "12 noon", "00:00" → "12 midnight", "06:30" → "6:30am". */
export function clock(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (m === 0 && h === 12) return '12 noon';
  if (m === 0 && (h === 0 || h === 24)) return '12 midnight';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h % 24 < 12 ? 'am' : 'pm'}`;
}
/**
 * The prayer hours, with their equivalent in a second time zone worked out for today, so the wording follows
 * the clocks when daylight-saving time starts or ends: "Monday to Friday, 6pm to 6am Nigerian time (12 noon to
 * 12 midnight EST)". Set by prayerDays, prayerFrom, prayerTo, prayerTimeZone, prayerZoneLabel and prayerAlsoZone
 * in the site settings; a plain prayerTimes sentence is used as it stands when the hours are not given.
 * Returns { text, from, to } where from and to are the next session's instants (for showing a visitor's own time).
 */
export function prayerSchedule(site, now = new Date()) {
  if (!site.prayerFrom || !site.prayerTo) return site.prayerTimes ? { text: site.prayerTimes } : null;
  const zone = site.prayerTimeZone || 'UTC';
  const local = new Date(now.getTime() + zoneOffset(zone, now) * 60000); // the zone's wall clock, read through the UTC getters
  const instant = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m);
    return new Date(guess - zoneOffset(zone, new Date(guess)) * 60000);
  };
  const from = instant(site.prayerFrom);
  let to = instant(site.prayerTo);
  if (to <= from) to = new Date(to.getTime() + 86400000);
  let text = `${site.prayerDays ? `${site.prayerDays}, ` : ''}${clock(site.prayerFrom)} to ${clock(site.prayerTo)} ${site.prayerZoneLabel || zone}`;
  if (site.prayerAlsoZone) {
    const inZone = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: site.prayerAlsoZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d);
    const abbr = new Intl.DateTimeFormat('en-US', { timeZone: site.prayerAlsoZone, timeZoneName: 'short' }).formatToParts(from).find((x) => x.type === 'timeZoneName')?.value || '';
    text += ` (${clock(inZone(from))} to ${clock(inZone(to))} ${abbr})`.replace(/ \)$/, ')');
  }
  // The first and last weekday of the run (0 = Sunday), so a visitor a day ahead or behind can be told their own days.
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const span = String(site.prayerDays || '').toLowerCase().match(new RegExp(`(${names.join('|')})\\s*(?:to|-|–)\\s*(${names.join('|')})`));
  return { text, from: from.toISOString(), to: to.toISOString(), day: local.getUTCDay(), days: span ? [names.indexOf(span[1]), names.indexOf(span[2])] : null };
}

/** Every place the network can be followed, in the order shown: [{ key, name, label, url }]. */
export function socialLinks(site, now = new Date()) {
  const out = [];
  const add = (key, name, label, url) => { if (url) out.push({ key, name, label, url }); };
  add('whatsapp', 'WhatsApp channel', site.name || 'Glorious Anchor', site.whatsappChannel);
  const hours = prayerSchedule(site, now);
  add('community', 'WhatsApp community', hours ? `Pray with us: ${hours.text}` : 'Join our prayer community', site.whatsappCommunity);
  add('telegram', 'Telegram', handleFrom(site.telegramChannel) || bare(site.telegramChannel), site.telegramChannel);
  add('youtube', 'YouTube', handleFrom(site.youtubeChannel) || bare(site.youtubeChannel), site.youtubeChannel);
  if (site.xHandle) add('x', 'X (Twitter)', `@${handle(site.xHandle)}`, `https://x.com/${encodeURIComponent(handle(site.xHandle))}`);
  if (site.facebookPage) add('facebook', 'Facebook', bare(profile(site.facebookPage, 'https://www.facebook.com/')), profile(site.facebookPage, 'https://www.facebook.com/'));
  if (site.instagram) add('instagram', 'Instagram', /^https?:/i.test(site.instagram) ? bare(site.instagram) : `@${handle(site.instagram)}`, profile(site.instagram, 'https://www.instagram.com/'));
  if (site.tiktok) add('tiktok', 'TikTok', /^https?:/i.test(site.tiktok) ? bare(site.tiktok) : `@${handle(site.tiktok)}`, profile(site.tiktok, 'https://www.tiktok.com/@'));
  return out;
}

/** How to reach the network: [{ name, label, url }]. */
export function contactDetails(site) {
  const out = [];
  if (site.contactEmail) out.push({ name: 'Email', label: site.contactEmail, url: `mailto:${site.contactEmail}` });
  if (site.phone) out.push({ name: 'Phone', label: site.phone, url: `tel:${String(site.phone).replace(/[^\d+]/g, '')}` });
  if (site.whatsappNumber) out.push({ name: 'WhatsApp', label: site.whatsappNumber, url: `https://wa.me/${String(site.whatsappNumber).replace(/\D/g, '')}` });
  if (site.address) out.push({ name: 'Address', label: site.address, url: '' });
  out.push({ name: 'Website', label: bare(site.url), url: `${base(site)}/` });
  return out;
}

/** The same details as plain text, ready to paste under a greeting or an announcement. */
export function detailsText(site, { mission } = {}) {
  const b = base(site);
  const lines = [`Website: ${b}`, `About us: ${b}/about/`, 'GAIN TV: https://gaintv.app', 'GAIN Radio: https://gainradio.app'];
  for (const s of socialLinks(site)) lines.push(`${s.name}: ${s.url}`);
  for (const c of contactDetails(site)) if (c.name !== 'Website') lines.push(`${c.name}: ${c.label}`);
  if (mission) lines.push(`Our mission (download): ${b}/${mission.path}`);
  return lines.join('\n');
}

/**
 * A sign-up for updates on WhatsApp. WhatsApp lets an organisation message only people who have asked for it,
 * so this collects the number together with that consent. It posts to the newsletter's own subscribe form
 * (Buttondown), which keeps the number as subscriber metadata under the tag "whatsapp-updates": nothing is
 * stored on this site. Empty when no Buttondown newsletter is set.
 */
export function whatsappSignupHtml(site) {
  const m = String(site.newsletter || '').match(/^https?:\/\/buttondown\.(?:com|email)\/([\w.-]+)\/?$/i);
  if (!m) return '';
  const full = (site.network || site.name).replace(/\s*\([^)]*\)\s*$/, '');
  return `<section class="about__section" id="whatsapp-updates">
      <h2>Get our updates on WhatsApp</h2>
      <p>Leave your WhatsApp number and we will send you our announcements, prayer calls and new articles there. You will also receive our daily email, and you can leave either at any time.</p>
      <form class="about__form" action="https://buttondown.com/api/emails/embed-subscribe/${esc(m[1])}" method="post" target="_blank">
        <input type="hidden" name="tag" value="whatsapp-updates">
        <input type="hidden" name="metadata__whatsapp_consent" value="yes">
        <label>Your name<input type="text" name="metadata__name" autocomplete="name" maxlength="80"></label>
        <label>WhatsApp number, with country code<input type="tel" name="metadata__whatsapp" required pattern="\\+?[0-9][0-9 \\(\\)\\-]{6,19}" placeholder="+234 801 234 5678" autocomplete="tel" title="Your number with its country code, for example +234 801 234 5678"></label>
        <label>Email address<input type="email" name="email" required placeholder="you@example.com" autocomplete="email"></label>
        <label class="about__consent"><input type="checkbox" required> I agree to receive messages from ${esc(full)} on WhatsApp at this number and by email. I can stop them at any time.</label>
        <button class="btn" type="submit">Sign me up</button>
        <p class="about__small">We use your number only to send you our own updates, and we never pass it to anyone else.</p>
      </form>
    </section>

`;
}

const row = ({ name, label, url }) => `<li class="about__item"><span class="about__name">${esc(name)}</span>${url
  ? `<a class="about__value" href="${esc(url)}"${/^https?:/.test(url) ? ' target="_blank" rel="noopener"' : ''}>${esc(label)}</a>`
  : `<span class="about__value">${esc(label)}</span>`}</li>`;

/**
 * @param site     the "site" block of feeds.json
 * @param mission  { path, bytes, pages } of the mission document inside the site, or null when there is none
 */
export function renderAboutPage(site, { mission = null, now = new Date(), writers = [] } = {}) {
  const hours = prayerSchedule(site, now);
  const b = base(site);
  const network = site.network || site.name;
  const short = (network.match(/\(([^)]+)\)/) || [])[1] || site.name;
  const full = network.replace(/\s*\([^)]*\)\s*$/, '');
  const socials = socialLinks(site, now);
  const contacts = contactDetails(site);
  const description = `About ${full} (${short}): who we are, our mission, how to contact us, and where to follow us on ${socials.slice(0, 4).map((s) => s.name.replace(/ channel| \(Twitter\)/, '')).join(', ')}.`;
  const size = !mission ? '' : mission.bytes < 1024 * 1024 ? `${Math.round(mission.bytes / 1024)} KB` : `${(mission.bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    url: `${b}/about/`,
    name: `About ${full}`,
    mainEntity: {
      '@type': 'Organization',
      name: full,
      alternateName: [short, site.name].filter((v, i, a) => v && a.indexOf(v) === i),
      url: `${b}/`,
      logo: `${b}/assets/icon-512.png`,
      ...(site.motto ? { slogan: site.motto } : {}),
      ...(site.contactEmail ? { email: site.contactEmail } : {}),
      ...(site.phone ? { telephone: site.phone } : {}),
      sameAs: [...socials.map((s) => s.url), 'https://gaintv.app', 'https://gainradio.app'],
    },
  };
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>About us — ${esc(full)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0b1f3a">
  <link rel="canonical" href="${esc(b)}/about/">
  <meta property="og:type" content="website">
  <meta property="og:title" content="About us — ${esc(full)} (${esc(short)})">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(b)}/assets/social.jpg">
  <meta property="og:url" content="${esc(b)}/about/">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../assets/anchor.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../styles.css">
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
  <script>if(location.hash==='#pray')location.replace('../pray/');</script>
</head>
<body class="article-page about-page">
  <header class="masthead"><div class="wrap masthead__row">
    <a class="brand" href="../" aria-label="${esc(site.name)} home"><svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><use href="../assets/anchor.svg#anchor"/></svg><span class="brand__text"><span class="brand__name">${esc(site.name)}</span><span class="brand__tag">About us</span></span></a>
    <nav class="masthead__tools article-nav">${membersOpen(site) ? '<a href="../members/">Members</a><a href="../">← Headlines</a>' : '<a href="../">← All headlines</a>'}</nav>
  </div></header>
  <main class="wrap about">
    <section class="about__head">
      <p class="digest__kicker">About us</p>
      <h1 class="digest__h1">${esc(full)} <span class="about__short">(${esc(short)})</span></h1>
      ${site.motto ? `<p class="about__motto">${esc(site.motto)}</p>` : ''}
      ${site.verse ? `<p class="about__verse">${esc(site.verse)}</p>` : ''}
    </section>

    <section class="about__section">
      <h2>Who we are</h2>
      <p>${esc(full)} is an outreach ministry, powered by prayer and training, that exists to proclaim the word of God with Jesus as the centrepoint and His work of salvation as the focus. Our assignment is Isaiah 61:1-2 and Luke 4:18-19: good news to the poor, healing for the broken-hearted, deliverance for the captives, and the proclamation of the acceptable year of the Lord.</p>
      <p>The name comes from Hebrews 6:19, the hope we have in Christ "as an anchor of the soul, both sure and stedfast". The initials, ${esc(short)}, say what we are for: in Paul's words, "that I might gain the more" (1 Corinthians 9:19). We are gainers of souls. We pray to gather, even as we gather to pray.</p>
    </section>

    <section class="about__section">
      <h2>What we do</h2>
      <ul class="about__list">
        <li class="about__item"><span class="about__name">${esc(site.name)}</span><span class="about__value"><a href="../">${esc(bare(site.url))}</a>: Christian news, voices and video from across the church, gathered in one place every day, with <a href="../articles/">our own articles</a>, a <a href="../digest/">daily digest</a>, a <a href="../church-finder/">church finder</a>, <a href="../harvest/">The Harvest</a> and a <a href="../quiz/">Bible quiz</a>.</span></li>
        <li class="about__item"><span class="about__name">GAIN TV</span><span class="about__value"><a href="https://gaintv.app">gaintv.app</a>: new Christian teaching, apologetics and worship videos every day.</span></li>
        <li class="about__item"><span class="about__name">GAIN Radio</span><span class="about__value"><a href="https://gainradio.app">gainradio.app</a>: sermons, podcasts and music to listen to.</span></li>
      </ul>
    </section>
${mission ? `
    <section class="about__section about__mission" id="mission">
      <h2>Our mission</h2>
      <p>The mission document records the encounters that gave birth to ${esc(short)}, the meaning of the name, and the what, why, how, when and where of the vision.</p>
      <p><a class="btn" href="../${esc(mission.path)}" download>Download the mission document</a> <span class="about__file">PDF${mission.pages ? `, ${mission.pages} pages` : ''}, ${esc(size)}</span></p>
    </section>
` : ''}
${site.whatsappCommunity ? `    <section class="about__section about__mission" id="pray">
      <h2>Pray with us</h2>
      <p>We pray to gather, even as we gather to pray. Our goal is a prayer platform that runs 24 hours a day, seven days a week, where prayer never stops until the Lord returns.</p>
      <p>For now, our prayer community meets on WhatsApp${hours ? `, ${esc(hours.text)}` : ''}. Everyone is welcome.</p>
      ${hours?.from ? `<p class="about__local" id="prayLocal" data-from="${hours.from}" data-to="${hours.to}" data-base="${esc(`${clock(site.prayerFrom)} to ${clock(site.prayerTo)}`)}" data-day="${hours.day}"${hours.days ? ` data-days="${hours.days.join(',')}"` : ''} hidden></p>
      <script>(function(){var e=document.getElementById('prayLocal');if(!e)return;try{var a=new Date(e.dataset.from),f=function(d){var h=d.getHours(),m=d.getMinutes();if(!m&&h===12)return'12 noon';if(!m&&!h)return'12 midnight';return(h%12||12)+(m?':'+(m<10?'0':'')+m:'')+(h<12?'am':'pm');};var t=f(a)+' to '+f(new Date(e.dataset.to));if(t===e.dataset.base)return;var z='';try{z=(Intl.DateTimeFormat().resolvedOptions().timeZone||'').split('/').pop().replace(/_/g,' ');}catch(x){}var w='';if(e.dataset.days){var n=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],s=(a.getDay()-Number(e.dataset.day)+7)%7,r=e.dataset.days.split(',');w=', '+n[(Number(r[0])+s)%7]+' to '+n[(Number(r[1])+s)%7];}e.innerHTML='<strong>In your time zone'+(z?' ('+z+')':'')+':</strong> '+t+w+'.';e.hidden=false;}catch(x){}})();</script>` : ''}
      <p><a class="btn" href="${esc(site.whatsappCommunity)}" target="_blank" rel="noopener">Join the prayer community on WhatsApp</a> <a class="btn btn--ghost" href="../pray/">Prayer times in your time zone</a></p>
    </section>

` : ''}${whatsappSignupHtml(site) ? `    ${whatsappSignupHtml(site)}` : ''}    <section class="about__section" id="follow">
      <h2>Follow us</h2>
      <ul class="about__list">
        ${socials.map(row).join('\n        ')}
        ${site.newsletter ? row({ name: 'Email newsletter', label: 'The daily digest in your inbox', url: site.newsletter }) : ''}
        ${row({ name: 'RSS', label: `${bare(site.url)}/feed.xml`, url: `${b}/feed.xml` })}
      </ul>
    </section>

${writers.length ? `    <section class="about__section" id="writers">
      <h2>Our writers</h2>
      <ul class="about__list">
        ${writers.map((w) => `<li class="about__item"><span class="about__name"><a href="../writers/${esc(w.slug)}/">${esc(w.displayName)}</a></span><span class="about__value">${esc([w.ministry, w.location].filter(Boolean).join(', '))}</span></li>`).join('\n        ')}
      </ul>
    </section>

` : ''}    <section class="about__section" id="contact">
      <h2>Contact us</h2>
      <ul class="about__list">
        ${contacts.map(row).join('\n        ')}
      </ul>
    </section>

    ${subscribeHtml(site)}
  </main>
  <footer class="footer">
    <div class="wrap footer__row">
      <div><p class="footer__verse">${esc(site.verse || '')}</p><p><strong>${esc(site.name)}</strong> · <a href="../">Back to the headlines</a> · <a href="../pray/">Prayer times</a>${membersOpen(site) ? ' · <a href="../members/">Members</a>' : ''}</p></div>
    </div>
  </footer>
</body>
</html>
`;
}

/**
 * The prayer-times page (/pray/): the one link to share when someone asks "when do you pray, in my time?".
 * It opens on the answer: the prayer hours in the visitor's own time zone, worked out on their device, whether the
 * prayer room is open now or when it next opens, and a time-zone checker for anyone praying with family or friends
 * elsewhere. The hours come from prayerDays, prayerFrom, prayerTo and prayerTimeZone in the site settings, so a
 * change there (or a daylight-saving change) needs no code change. Without JavaScript the page still shows the hours
 * in the set time zone.
 */
const CHECK_ZONES = [
  ['Africa/Lagos', 'Lagos, Abuja, Kinshasa'], ['Africa/Accra', 'Accra, Dakar'], ['Africa/Johannesburg', 'Johannesburg, Harare'],
  ['Africa/Nairobi', 'Nairobi, Kampala, Addis Ababa'], ['Africa/Cairo', 'Cairo'], ['Europe/London', 'London, Dublin'],
  ['Europe/Berlin', 'Berlin, Paris, Rome, Madrid'], ['Asia/Dubai', 'Dubai'], ['Asia/Kolkata', 'India'], ['Asia/Singapore', 'Singapore, Manila'],
  ['Asia/Seoul', 'Seoul, Tokyo'], ['Australia/Sydney', 'Sydney, Melbourne'], ['America/Sao_Paulo', 'São Paulo'],
  ['America/New_York', 'New York, Toronto, Atlanta (Eastern)'], ['America/Chicago', 'Chicago, Houston, Dallas (Central)'],
  ['America/Denver', 'Denver (Mountain)'], ['America/Los_Angeles', 'Los Angeles, Seattle (Pacific)'],
];

export function renderPrayPage(site, { now = new Date() } = {}) {
  const hours = prayerSchedule(site, now);
  const b = base(site);
  const network = site.network || site.name;
  const short = (network.match(/\(([^)]+)\)/) || [])[1] || site.name;
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const span = String(site.prayerDays || '').toLowerCase().match(new RegExp(`(${names.join('|')})\\s*(?:to|-|–)\\s*(${names.join('|')})`));
  const cfg = hours?.from && span ? { from: site.prayerFrom, to: site.prayerTo, zone: site.prayerTimeZone || 'UTC', days: [names.indexOf(span[1]), names.indexOf(span[2])] } : null;
  const setText = hours ? hours.text : '';
  const description = `When ${short} prays, in your own time zone${setText ? `: ${setText}` : ''}. Join the prayer room on WhatsApp.`;
  const title = `Prayer times in your time zone — ${short} prayer room`;
  const options = CHECK_ZONES.map(([z, label]) => `<option value="${esc(z)}">${esc(label)}</option>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0b1f3a">
  <link rel="canonical" href="${esc(b)}/pray/">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(b)}/assets/social.jpg">
  <meta property="og:url" content="${esc(b)}/pray/">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../assets/anchor.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../styles.css">
</head>
<body class="article-page about-page pray-page">
  <header class="masthead"><div class="wrap masthead__row">
    <a class="brand" href="../" aria-label="${esc(site.name)} home"><svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><use href="../assets/anchor.svg#anchor"/></svg><span class="brand__text"><span class="brand__name">${esc(site.name)}</span><span class="brand__tag">Pray with us</span></span></a>
    <nav class="masthead__tools article-nav">${membersOpen(site) ? '<a href="../members/">Members</a>' : ''}<a href="../about/">About us</a></nav>
  </div></header>
  <main class="wrap about">
    <section class="pray" id="your-time" aria-live="polite">
      <p class="digest__kicker">${esc(short)} prayer room</p>
      <h1 class="pray__h1">When we pray, in your time</h1>
      <div class="pray__card">
        <p class="pray__where" id="prayWhere">${hours ? `Set in ${esc(site.prayerZoneLabel || site.prayerTimeZone || 'UTC')}` : ''}</p>
        <p class="pray__time" id="prayTime">${hours ? esc(`${clock(site.prayerFrom)} to ${clock(site.prayerTo)}`) : esc(setText)}</p>
        <p class="pray__days" id="prayDays">${site.prayerDays ? esc(site.prayerDays) : ''}</p>
        <p class="pray__status" id="prayStatus" hidden></p>
        ${site.whatsappCommunity ? `<p class="pray__join"><a class="btn" href="${esc(site.whatsappCommunity)}" target="_blank" rel="noopener">Join the prayer room on WhatsApp</a></p>` : ''}
      </div>
${cfg ? `      <div class="pray__check">
        <label for="prayZone">Check another time zone</label>
        <select id="prayZone"><option value="">My time zone</option>${options}</select>
        <p class="pray__other" id="prayOther" hidden></p>
      </div>` : ''}
      <p class="pray__set">${hours ? `The hours are set in ${esc(site.prayerZoneLabel || site.prayerTimeZone || 'UTC')}: ${esc(hours.text)}.` : ''} Each night's prayer runs past midnight into the next morning.</p>
    </section>

    <section class="about__section">
      <h2>A prayer room that never closes</h2>
      <p>We pray to gather, even as we gather to pray. Our goal is a prayer platform that runs 24 hours a day, seven days a week, where prayer never stops until the Lord returns. As more people join, we add hours until the watch runs day and night.</p>
      <p>Everyone is welcome. Come in for an hour or stay the night. <a href="../about/">More about ${esc(short)}</a>.</p>
    </section>
  </main>
  <footer class="footer">
    <div class="wrap footer__row">
      <div><p class="footer__verse">${esc(site.verse || '')}</p><p><strong>${esc(site.name)}</strong> · <a href="../">Headlines</a> · <a href="../about/">About us</a>${membersOpen(site) ? ' · <a href="../members/">Members</a>' : ''}</p></div>
    </div>
  </footer>
${cfg ? `  <script>window.PRAY=${JSON.stringify(cfg)};</script>
  <script>${PRAY_SCRIPT}</script>` : ''}
</body>
</html>
`;
}

// Runs in the visitor's browser. Works out each prayer night as real instants from the hours set in the site's time
// zone (following daylight saving), then shows them on the visitor's clock, or on the clock of the zone they pick.
const PRAY_SCRIPT = `(function(){var P=window.PRAY;if(!P)return;
function parts(z,d){var o={};new Intl.DateTimeFormat('en-US',{timeZone:z,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',weekday:'short'}).formatToParts(d).forEach(function(p){o[p.type]=p.value;});return o;}
function off(z,d){var p=parts(z,d);return (Date.UTC(+p.year,+p.month-1,+p.day,+p.hour%24,+p.minute,+p.second)-d.getTime())/60000;}
function at(y,m,d,hm){var t=hm.split(':'),g=Date.UTC(y,m,d,+t[0],+t[1]);return new Date(g-off(P.zone,new Date(g))*60000);}
var WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],DAY=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function inRun(w){var a=P.days[0],b=P.days[1];return a<=b?(w>=a&&w<=b):(w>=a||w<=b);}
function nights(now){var out=[],p=parts(P.zone,now),base=Date.UTC(+p.year,+p.month-1,+p.day);for(var i=-1;i<9;i++){var d=new Date(base+i*864e5);if(!inRun(d.getUTCDay()))continue;var s=at(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),P.from),e=at(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),P.to);if(e<=s)e=new Date(e.getTime()+864e5);out.push([s,e]);}return out;}
function clock(z,d){var p=parts(z,d),h=+p.hour%24,m=+p.minute;if(!m&&h===12)return '12 noon';if(!m&&!h)return '12 midnight';return (h%12||12)+(m?':'+(m<10?'0':'')+m:'')+(h<12?'am':'pm');}
function wd(z,d){return DAY[WD.indexOf(parts(z,d).weekday)];}
function first(z,list){var seen={},o=[];list.forEach(function(n){var k=wd(z,n[0]);if(!seen[k]){seen[k]=1;o.push(n);}});return o;}
function describe(z,now){var list=nights(now),wk=[],p=parts(P.zone,now),base=Date.UTC(+p.year,+p.month-1,+p.day),w0=new Date(base).getUTCDay();
 for(var i=0;i<7;i++){var dd=(P.days[0]+i)%7;if(!inRun(dd))continue;var shift=(dd-w0+7)%7,d=new Date(base+shift*864e5);wk.push(at(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),P.from));}
 var s=list[0][0],e=list[0][1],days=wk.length?wd(z,wk[0])+' to '+wd(z,wk[wk.length-1]):'';
 for(var j=0;j<list.length;j++){if(list[j][1]>now){s=list[j][0];e=list[j][1];break;}}
 return {time:clock(z,s)+' to '+clock(z,e),days:days,open:s<=now&&now<e,start:s,end:e};}
function span(ms){var m=Math.max(1,Math.round(ms/6e4)),d=Math.floor(m/1440),h=Math.floor(m%1440/60),mm=m%60,o=[];if(d)o.push(d+(d>1?' days':' day'));if(h)o.push(h+(h>1?' hours':' hour'));if(!d&&mm&&h<3)o.push(mm+(mm>1?' minutes':' minute'));return o.join(' ');}
var here='';try{here=Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(x){}
function name(z){return z?z.split('/').pop().replace(/_/g,' '):'';}
function show(){var now=new Date(),z=here||P.zone,r=describe(z,now);
 document.getElementById('prayWhere').textContent='In your time zone'+(here?' ('+name(here)+')':'');
 document.getElementById('prayTime').textContent=r.time;document.getElementById('prayDays').textContent=r.days;
 var st=document.getElementById('prayStatus');st.hidden=false;st.className='pray__status'+(r.open?' pray__status--open':'');
 st.textContent=r.open?'The prayer room is open now, until '+clock(z,r.end)+'.':'Next prayer: '+wd(z,r.start)+' at '+clock(z,r.start)+', in '+span(r.start-now)+'.';
 var sel=document.getElementById('prayZone'),o=document.getElementById('prayOther');if(sel&&o){if(sel.value){var q=describe(sel.value,now),lab=sel.options[sel.selectedIndex].text;o.innerHTML='';var b=document.createElement('strong');b.textContent=lab+': ';o.appendChild(b);o.appendChild(document.createTextNode(q.time+', '+q.days+'.'));o.hidden=false;}else o.hidden=true;}}
try{show();var sel=document.getElementById('prayZone');if(sel)sel.addEventListener('change',show);setInterval(show,60000);}catch(x){}
})();`;
