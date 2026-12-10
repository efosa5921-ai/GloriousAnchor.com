/**
 * Writer profiles: the people who write for the site, kept in writers.json.
 *
 *   { "writers": [ { "slug": "cyril-ineh", "name": "Cyril Ineh", "title": "Apostle",
 *       "aliases": ["Apst. Cyril Ineh"], "ministry": "…", "location": "Benin City, Nigeria",
 *       "role": "Founder", "address": "…", "bio": "One paragraph.\n\nAnother.", "quote": "In the writer's words.",
 *       "beliefs": ["…"], "photo": "images/…jpg",
 *       "phone": ["…"], "email": "…", "website": "https://…", "links": [{ "label": "YouTube", "url": "https://…" }] } ] }
 *
 * Each writer gets a page at /writers/<slug>/ listing their articles. An article whose `author:` names a writer
 * (with or without the title, or by an alias) links its byline to that page and carries a short "About the writer"
 * box. Only what is in the file is shown, and the file is public like the rest of the repository, so a phone
 * number, an email address or a date of birth goes in only when the writer wants it published.
 */

import { base, subscribeHtml } from './seo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TITLES = /^(apostle|apst|apostle\.|pastor|pst|ps|rev|revd|reverend|dr|bishop|bp|prophet|prophetess|evangelist|evang|elder|deacon|deaconess|prof|professor|mr|mrs|ms|sir|fr|father)\.?\s+/i;
/** A name reduced to what identifies the person: lower case, no title, no punctuation. */
export const nameKey = (s) => { let n = String(s || '').trim(); let prev; do { prev = n; n = n.replace(TITLES, ''); } while (n !== prev); return n.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim(); };
const slugify = (s) => nameKey(s).replace(/ /g, '-');
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);

/** Tidy the file's entries; an entry without a name is dropped, and a slug is made from the name when none is given. */
export function validateWriters(raw) {
  const seen = new Set(), out = [];
  for (const w of (raw && raw.writers) || []) {
    const name = String(w.name || '').trim();
    if (!name) continue;
    const slug = String(w.slug || slugify(name)).toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const title = String(w.title || '').trim();
    out.push({
      slug, name, title, displayName: title ? `${title} ${name}` : name,
      keys: new Set([name, ...list(w.aliases)].map(nameKey).filter(Boolean)),
      ministry: String(w.ministry || '').trim(), role: String(w.role || '').trim(), location: String(w.location || '').trim(), address: String(w.address || '').trim(),
      bio: String(w.bio || '').trim(), quote: String(w.quote || '').trim(), beliefs: list(w.beliefs), photo: String(w.photo || '').trim(),
      phone: list(w.phone), email: String(w.email || '').trim(), website: String(w.website || '').trim(),
      links: (Array.isArray(w.links) ? w.links : []).filter((l) => l && l.url && /^https?:\/\//i.test(l.url)).map((l) => ({ label: String(l.label || l.url).trim(), url: String(l.url).trim() })),
    });
  }
  return out;
}

/** The writer an article's author line names, or null. */
export function writerFor(author, writers) {
  const key = nameKey(author);
  return key ? (writers || []).find((w) => w.keys.has(key)) || null : null;
}

/** One line about the writer: "Apostle Cyril Ineh, God's Kingdom and Glory Ministries, Benin City, Nigeria". */
export const writerLine = (w) => [w.role && w.ministry ? `${w.role}, ${w.ministry}` : w.ministry || w.role, w.location].filter(Boolean).join(', ');

/** The byline on an article: the author's name, linked to the profile when there is one. `up` leads to the site root. */
export function bylineHtml(author, writers, up = '../../') {
  const w = writerFor(author, writers);
  return w ? `<a class="article__author" href="${up}writers/${esc(w.slug)}/" rel="author">${esc(author)}</a>` : esc(author);
}

/** The "About the writer" box under an article. Empty when the author has no profile. */
export function writerBoxHtml(author, writers, up = '../../') {
  const w = writerFor(author, writers);
  if (!w) return '';
  const first = w.bio.split(/\n\s*\n/)[0] || '';
  return `<aside class="writer-box" aria-label="About the writer">
        ${w.photo ? `<img class="writer-box__photo" src="${up}articles/${esc(w.photo)}" alt="${esc(w.displayName)}" loading="lazy">` : ''}
        <div><p class="writer-box__label">About the writer</p>
        <p class="writer-box__name"><a href="${up}writers/${esc(w.slug)}/">${esc(w.displayName)}</a></p>
        ${writerLine(w) ? `<p class="writer-box__line">${esc(writerLine(w))}</p>` : ''}
        ${first ? `<p class="writer-box__bio">${esc(first)}</p>` : ''}</div>
      </aside>`;
}

const fmtDate = (t) => new Date(t).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const row = (name, html) => `<li class="about__item"><span class="about__name">${esc(name)}</span><span class="about__value">${html}</span></li>`;

/** The profile page at /writers/<slug>/. `posts` are the published articles, newest first. */
export function renderWriterPage(writer, posts, site) {
  const b = base(site), w = writer, url = `${b}/writers/${w.slug}/`;
  const theirs = posts.filter((p) => writerFor(p.author, [w]));
  const line = writerLine(w);
  const description = `${w.displayName}${line ? `, ${line}` : ''}: profile and articles on ${site.name}.`.slice(0, 200);
  const image = w.photo ? `${b}/articles/${w.photo}` : `${b}/assets/social.jpg`;
  const contact = [
    ...w.phone.map((p) => row('Phone', `<a href="tel:${esc(p.replace(/[^\d+]/g, ''))}">${esc(p)}</a>`)),
    w.email ? row('Email', `<a href="mailto:${esc(w.email)}">${esc(w.email)}</a>`) : '',
    w.website ? row('Website', `<a href="${esc(w.website)}" target="_blank" rel="noopener">${esc(w.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`) : '',
    ...w.links.map((l) => row(l.label, `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`)),
  ].filter(Boolean);
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'ProfilePage', url, name: w.displayName,
    mainEntity: {
      '@type': 'Person', '@id': `${url}#person`, name: w.name, ...(w.title ? { honorificPrefix: w.title } : {}), url,
      ...(w.photo ? { image } : {}), ...(w.bio ? { description: w.bio.split(/\n\s*\n/)[0] } : {}),
      ...(w.ministry ? { worksFor: { '@type': 'Organization', name: w.ministry, ...(w.address ? { address: w.address } : {}) } } : {}),
      ...(w.role ? { jobTitle: w.role } : {}),
      ...([w.website, ...w.links.map((l) => l.url)].filter(Boolean).length ? { sameAs: [w.website, ...w.links.map((l) => l.url)].filter(Boolean) } : {}),
    },
  };
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(w.displayName)} — ${esc(site.name)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0b1f3a">
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="profile">
  <meta property="og:title" content="${esc(w.displayName)} — ${esc(site.name)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:url" content="${esc(url)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../../assets/anchor.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../../styles.css">
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
</head>
<body class="article-page about-page writer-page">
  <header class="masthead"><div class="wrap masthead__row">
    <a class="brand" href="../../" aria-label="${esc(site.name)} home"><svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><use href="../../assets/anchor.svg#anchor"/></svg><span class="brand__text"><span class="brand__name">${esc(site.name)}</span><span class="brand__tag">Our writers</span></span></a>
    <nav class="masthead__tools article-nav"><a href="../../">← All headlines</a></nav>
  </div></header>
  <main class="wrap about">
    <section class="about__head writer__head">
      ${w.photo ? `<img class="writer__photo" src="../../articles/${esc(w.photo)}" alt="${esc(w.displayName)}">` : ''}
      <div>
        <p class="digest__kicker">Writer</p>
        <h1 class="digest__h1">${esc(w.displayName)}</h1>
        ${line ? `<p class="about__motto writer__line">${esc(line)}</p>` : ''}
      </div>
    </section>
${w.bio ? `
    <section class="about__section">
      <h2>About</h2>
      ${w.bio.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim())}</p>`).join('\n      ')}
      ${w.quote ? `<blockquote class="writer__quote"><p>“${esc(w.quote)}”</p><footer>${esc(w.displayName)}</footer></blockquote>` : ''}
    </section>
` : ''}${w.beliefs.length ? `
    <section class="about__section" id="beliefs">
      <h2>Statement of faith</h2>
      <ul class="writer__beliefs">
        ${w.beliefs.map((x) => `<li>${esc(x)}</li>`).join('\n        ')}
      </ul>
    </section>
` : ''}${w.ministry || w.address ? `
    <section class="about__section">
      <h2>Ministry</h2>
      <ul class="about__list">
        ${w.ministry ? row('Ministry', esc(w.ministry)) : ''}
        ${w.role ? row('Role', esc(w.role)) : ''}
        ${w.address ? row('Address', esc(w.address)) : w.location ? row('Location', esc(w.location)) : ''}
      </ul>
    </section>
` : ''}${contact.length ? `
    <section class="about__section" id="contact">
      <h2>Contact</h2>
      <ul class="about__list">
        ${contact.join('\n        ')}
      </ul>
    </section>
` : ''}
    <section class="about__section" id="articles">
      <h2>Articles by ${esc(w.displayName)}</h2>
      ${theirs.length
    ? `<ul class="article__more writer__articles">${theirs.map((p) => `<li><a href="../../articles/${esc(p.slug)}/">${esc(p.title)}</a> <span class="muted">${esc(fmtDate(p.publishedAt))}</span></li>`).join('')}</ul>`
    : `<p class="muted">Articles by ${esc(w.displayName)} will be listed here as they are published.</p>`}
    </section>

    ${subscribeHtml(site)}
  </main>
  <footer class="footer">
    <div class="wrap footer__row">
      <div><p class="footer__verse">${esc(site.verse || '')}</p><p><strong>${esc(site.name)}</strong> · <a href="../../">Back to the headlines</a> · <a href="../../about/">About us</a></p></div>
    </div>
  </footer>
</body>
</html>
`;
}
