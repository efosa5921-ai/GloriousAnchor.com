/** SEO helpers: sitemap, JSON-LD structured data, and pre-rendered headline cards for crawlers. */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const base = (site) => String(site.url || '').replace(/\/$/, '');

export function sitemapXml(entries) {
  const rows = entries.map((e) => `  <url><loc>${esc(e.url)}</loc>${e.lastmod ? `<lastmod>${new Date(e.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}${e.changefreq ? `<changefreq>${e.changefreq}</changefreq>` : ''}${e.priority != null ? `<priority>${e.priority}</priority>` : ''}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`;
}

/** Serialise JSON-LD safely inside a <script> tag. */
export const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

/** CollectionPage + ItemList for a section landing page: tells search engines what the page gathers. */
export function sectionJsonLd({ site, url, name, description, items }) {
  const b = base(site);
  return jsonLd({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', '@id': `${url}#page`, name: `${name} — ${site.name}`, url, description, isPartOf: { '@id': `${b}/#site` },
      mainEntity: { '@type': 'ItemList', itemListElement: items.slice(0, 12).map((a, i) => ({ '@type': 'ListItem', position: i + 1, name: a.title, url: a.url })) } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: site.name, item: `${b}/` }, { '@type': 'ListItem', position: 2, name, item: url }] },
  ] });
}

/** Static links to every section page (plain HTML, so crawlers can follow them). prefix is '' on the home page and '../' on sub-pages. */
export function sectionLinksHtml(sections, prefix = '') {
  if (!sections.length) return '';
  return `Sections: ${sections.map((s) => `<a href="${esc(prefix)}${esc(s.slug)}/">${esc(s.label)}</a>`).join(' · ')}`;
}

export function homeJsonLd(site) {
  const b = base(site);
  return jsonLd({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': `${b}/#org`, name: site.name, url: `${b}/`, logo: `${b}/assets/icon-512.png`, description: site.tagline },
    { '@type': 'WebSite', '@id': `${b}/#site`, name: site.name, url: `${b}/`, publisher: { '@id': `${b}/#org` }, potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${b}/?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } },
  ] });
}

export function articleJsonLd(post, site, authorUrl = '') {
  const b = base(site);
  return jsonLd({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', '@id': `${post.url}#article`, headline: post.title, description: post.summary, url: post.url, mainEntityOfPage: post.url,
      datePublished: new Date(post.publishedAt).toISOString(), dateModified: new Date(post.updatedAt || post.publishedAt).toISOString(), inLanguage: 'en',
      author: post.author && post.author !== site.name ? { '@type': 'Person', name: post.author, ...(authorUrl ? { url: authorUrl, '@id': `${authorUrl}#person` } : {}) } : { '@id': `${b}/#org` },
      publisher: { '@id': `${b}/#org` }, ...(post.image ? { image: [post.image] } : {}), wordCount: post.wordCount || post.readingMinutes * 220,
      isAccessibleForFree: true, speakable: { '@type': 'SpeakableSpecification', cssSelector: ['.article__title', '.article__body > p:first-of-type'] },
      ...(post.about?.length ? { about: post.about.map((a) => ({ '@type': 'Thing', name: a.name, ...(a.sameAs ? { sameAs: a.sameAs } : {}) })) } : {}),
      ...(post.keywords?.length ? { keywords: post.keywords.join(', ') } : {}), ...(post.categories?.length ? { articleSection: post.categories.join(', ') } : {}) },
    ...(post.faq?.length ? [{ '@type': 'FAQPage', '@id': `${post.url}#faq`, mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) }] : []),
    { '@type': 'Organization', '@id': `${b}/#org`, name: site.name, url: `${b}/`, logo: `${b}/assets/icon-512.png` },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: site.name, item: `${b}/` },
      { '@type': 'ListItem', position: 2, name: 'Articles', item: `${b}/articles/` },
      { '@type': 'ListItem', position: 3, name: post.title, item: post.url } ] },
  ] });
}

export function churchJsonLd(c, site) {
  const b = base(site);
  const out = { '@context': 'https://schema.org', '@type': 'Church', '@id': `${c.url}#church`, name: c.name, url: c.url, ...(c.website ? { sameAs: c.website } : {}),
    ...(c.address ? { address: { '@type': 'PostalAddress', streetAddress: c.address } } : {}),
    ...(c.lat != null ? { geo: { '@type': 'GeoCoordinates', latitude: c.lat, longitude: c.lng } } : {}),
    ...(c.phone ? { telephone: c.phone } : {}), ...(c.denomination ? { additionalType: c.denomination } : {}), ...(c.serviceTimes ? { openingHours: c.serviceTimes } : {}),
    isPartOf: { '@type': 'WebSite', '@id': `${b}/#site` } };
  return jsonLd(out);
}

/** Static cards for the front page so crawlers (and no-JS visitors) see real headlines. Replaced by the app once data loads. */
export const proxied = (template, url, w) => (template && url && !/^https?:\/\/gloriousanchor\.com\//.test(url) ? template.replace(/\{url\}/g, encodeURIComponent(url)).replace('{w}', String(w)) : url);

/** A designed stand-in for cards without a picture: the source name on one of six brand gradients, with the anchor. */
export function coverIndex(key = '') { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 6; }
export function coverHtml(a) {
  return `<span class="cover cover--${coverIndex(a.sourceId || a.source)}" aria-hidden="true"><svg viewBox="0 0 32 32"><use href="/assets/anchor.svg#anchor"/></svg><b>${esc(a.source || '')}</b></span>`;
}
const KIND_LABEL = { news: 'News', article: 'Article', video: 'Video', audio: 'Audio', social: 'Post', pick: 'Pick' };
const IMG_FALLBACK = `onerror="if(this.dataset.alt&amp;&amp;this.src!==this.dataset.alt){this.src=this.dataset.alt}else{var c=this.closest('.card');c&amp;&amp;c.classList.add(c.classList.contains('card--social')?'card--noimg':'card--cover');this.parentNode.innerHTML=c&amp;&amp;c.dataset.cover||''}"`;
/**
 * A static story card in the site's card markup (used by the digest, story pages and prerendered headlines).
 * href: where the card links; summary/date: whether to show them; extra: extra classes.
 */
export function cardHtml(a, { href = a.url, imageProxy = '', site = null, summary = true, date = true, extra = '' } = {}) {
  const who = a.internal && site ? site.name : (a.source || '');
  const cls = `card card--${a.kind || 'news'}${a.image ? '' : a.kind === 'social' ? ' card--noimg' : ' card--cover'}${a.pinned ? ' card--pinned' : ''}${extra ? ` ${extra}` : ''}`;
  const cover = a.kind === 'social' ? '' : coverHtml({ ...a, source: who });
  const media = a.image
    ? `<a class="card__media" tabindex="-1" aria-hidden="true" href="${esc(href)}"><img loading="lazy" decoding="async" src="${esc(proxied(imageProxy, a.image, 480))}" data-alt="${esc(a.image)}" alt="" ${IMG_FALLBACK}></a>`
    : cover ? `<a class="card__media" tabindex="-1" aria-hidden="true" href="${esc(href)}">${cover}</a>` : '';
  const kind = a.internal ? (a.pinned ? 'Pinned' : 'Ours') : a.pinned ? 'Pinned pick' : (KIND_LABEL[a.kind] || 'News');
  return `<article class="${cls}" data-cover="${esc(cover)}">
  ${media}
  <div class="card__body">
    <div class="card__meta"><span class="card__kind">${kind}</span><span class="card__source">${esc(who)}</span>${date ? `<span class="dot">·</span><time datetime="${new Date(a.publishedAt).toISOString()}">${new Date(a.publishedAt).toISOString().slice(0, 10)}</time>` : ''}</div>
    <h3 class="card__title"><a href="${esc(href)}"${a.internal ? '' : ' rel="noopener"'}>${esc(a.title)}</a></h3>
    ${summary && a.summary ? `<p class="card__summary">${esc(a.summary)}</p>` : ''}
  </div>
</article>`;
}
/**
 * Email sign-up box. site.newsletter is the public sign-up page (e.g. https://buttondown.com/name); Buttondown
 * pages get an inline form posting to their embed endpoint, anything else gets a button to the page.
 */
/** "Follow us" links: WhatsApp channel, Telegram channel, X. Only the ones set in feeds.json → site appear. */
/** A row of share buttons for a page: WhatsApp, X, Facebook, Telegram, email, copy link, and the phone's own share sheet. */
export function shareBarHtml({ url, title, summary = '', site, label = 'Share' }) {
  const via = `via ${site?.name || 'Glorious Anchor'}`;
  // Whole post for pasting into a WhatsApp channel or group: headline, summary, link. Typing the headline by hand
  // in WhatsApp's channel composer loses everything above the link preview, so give the owner the text ready-made.
  const post = [title, summary, url].filter(Boolean).join('\n\n');
  const e = encodeURIComponent;
  const links = [
    ['WhatsApp', `https://wa.me/?text=${e(`${title}\n${url}\n\n${via}`)}`, 'whatsapp'],
    ['X', `https://twitter.com/intent/tweet?text=${e(`${title} ${via}`)}&url=${e(url)}`, 'x'],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`, 'facebook'],
    ['Telegram', `https://t.me/share/url?url=${e(url)}&text=${e(`${title}\n${via}`)}`, 'telegram'],
    ['Email', `mailto:?subject=${e(title)}&body=${e(`${url}\n\n${via}`)}`, 'email'],
  ];
  return `<nav class="sharebar" aria-label="${esc(label)} this page" data-url="${esc(url)}" data-title="${esc(title)}" data-via="${esc(via)}" data-post="${esc(post)}">
  <span class="sharebar__label">${esc(label)}</span>
  ${links.map(([text, href, k]) => `<a class="sharebar__link sharebar__link--${k}" href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`).join('\n  ')}
  <button class="sharebar__link sharebar__link--copy" type="button" data-copy>Copy link</button>
  <button class="sharebar__link sharebar__link--copy" type="button" data-copy-post title="Headline, summary and link, ready to paste into WhatsApp">Copy post</button>
  <button class="sharebar__link sharebar__link--native" type="button" data-share hidden>Share…</button>
</nav>
<script>(function(){var b=document.querySelector('.sharebar');if(!b)return;var u=b.dataset.url,t=b.dataset.title,v=b.dataset.via;function cp(c,text,done){c.addEventListener('click',function(){(navigator.clipboard?navigator.clipboard.writeText(text):Promise.reject()).then(function(){var was=c.textContent;c.textContent=done;setTimeout(function(){c.textContent=was;},1500);},function(){window.prompt('Copy this',text);});});}cp(b.querySelector('[data-copy]'),u,'Copied!');cp(b.querySelector('[data-copy-post]'),b.dataset.post,'Copied, paste it in WhatsApp');var n=b.querySelector('[data-share]');if(navigator.share){n.hidden=false;n.addEventListener('click',function(){navigator.share({title:t,text:t+' — '+v,url:u}).catch(function(){});});}})();</script>`;
}

export function followHtml(site, { label = 'Follow us' } = {}) {
  const links = [];
  if (site.whatsappChannel) links.push(['WhatsApp channel', site.whatsappChannel, 'whatsapp']);
  if (site.telegramChannel) links.push(['Telegram', site.telegramChannel, 'telegram']);
  if (site.youtubeChannel) links.push(['YouTube', site.youtubeChannel, 'youtube']);
  if (site.xHandle) links.push([`@${site.xHandle.replace(/^@/, '')} on X`, `https://x.com/${encodeURIComponent(site.xHandle.replace(/^@/, ''))}`, 'x']);
  if (!links.length) return '';
  return `<nav class="follow" aria-label="${esc(label)}"><span class="follow__label">${esc(label)}</span>${links.map(([text, href, k]) => `<a class="follow__link follow__link--${k}" href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`).join('')}</nav>`;
}
export function subscribeHtml(site, { compact = false } = {}) {
  const url = site.newsletter;
  if (!url) return followHtml(site);
  const m = url.match(/^https?:\/\/buttondown\.(?:com|email)\/([\w.-]+)\/?$/i);
  const form = m
    ? `<form class="subscribe__form" action="https://buttondown.com/api/emails/embed-subscribe/${esc(m[1])}" method="post" target="_blank">
      <input type="email" name="email" placeholder="you@example.com" required aria-label="Email address" autocomplete="email">
      <button class="btn" type="submit">Subscribe</button>
    </form>`
    : `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Subscribe by email</a>`;
  return `<section class="subscribe${compact ? ' subscribe--compact' : ''}" aria-label="Email newsletter">
    <div class="subscribe__text"><strong>Every morning, in your inbox.</strong> The day's best Christian news, articles and video from ${esc(site.name)}. Free, no spam, leave any time.</div>
    ${form}
  </section>${followHtml(site)}`;
}
export function prerenderCards(articles, n = 24, imageProxy = '') {
  const pinned = articles.filter((a) => a.pinned);
  const rest = articles.filter((a) => !a.pinned);
  const list = [...pinned, ...rest].slice(0, n);
  return list.map((a) => `<article class="card${a.image ? '' : a.kind === 'social' ? ' card--noimg' : ' card--cover'}">
  ${a.image ? `<a class="card__media" tabindex="-1" aria-hidden="true" href="${esc(a.url)}"><img loading="lazy" decoding="async" src="${esc(proxied(imageProxy, a.image, 480))}" data-alt="${esc(a.image)}" alt="" onerror="if(this.dataset.alt&amp;&amp;this.src!==this.dataset.alt){this.src=this.dataset.alt}else{this.closest('.card')?.classList.add('card--noimg');this.parentNode.remove()}"></a>` : a.kind === 'social' ? '' : `<a class="card__media" tabindex="-1" aria-hidden="true" href="${esc(a.url)}">${coverHtml(a)}</a>`}
  <div class="card__body">
    <div class="card__meta"><span class="card__source">${esc(a.source)}</span><span class="dot">·</span><time datetime="${new Date(a.publishedAt).toISOString()}">${new Date(a.publishedAt).toISOString().slice(0, 10)}</time></div>
    <h3 class="card__title"><a href="${esc(a.url)}"${a.internal ? '' : ' rel="noopener"'}>${esc(a.title)}</a></h3>
    ${a.summary ? `<p class="card__summary">${esc(a.summary)}</p>` : ''}
  </div>
</article>`).join('\n');
}

export function metaTags({ title, description, url, image, type = 'website', site, published, modified, author, tags }) {
  return [
    url ? `<link rel="canonical" href="${esc(url)}">` : '',
    `<meta property="og:type" content="${type}">`, `<meta property="og:site_name" content="${esc(site.name)}">`,
    url ? `<meta property="og:url" content="${esc(url)}">` : '', title ? `<meta property="og:title" content="${esc(title)}">` : '',
    description ? `<meta property="og:description" content="${esc(description)}">` : '', image ? `<meta property="og:image" content="${esc(image)}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`, title ? `<meta name="twitter:title" content="${esc(title)}">` : '',
    description ? `<meta name="twitter:description" content="${esc(description)}">` : '', image ? `<meta name="twitter:image" content="${esc(image)}">` : '',
    published ? `<meta property="article:published_time" content="${new Date(published).toISOString()}">` : '',
    modified ? `<meta property="article:modified_time" content="${new Date(modified).toISOString()}">` : '',
    author ? `<meta property="article:author" content="${esc(author)}">` : '',
    ...(tags || []).slice(0, 10).map((t) => `<meta property="article:tag" content="${esc(t)}">`),
  ].filter(Boolean).join('\n  ');
}

export const churchSlug = (c) => String(c.name).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'church';
