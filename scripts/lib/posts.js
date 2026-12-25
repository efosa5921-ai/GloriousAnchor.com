/**
 * Our own articles: Markdown files in articles/ become pages on the site, cards on the front page,
 * and an RSS feed at /articles/feed.xml.
 *
 * A file looks like:
 *   ---
 *   title: Why we started Glorious Anchor
 *   date: 2026-10-15
 *   author: The Glorious Anchor team
 *   summary: One or two sentences shown on the card.
 *   image: images/anchor-sunrise.jpg        (a file in articles/images/, or a full URL; optional)
 *   pinned: true                            (optional: lead the front page for three days; a date keeps it until then, "always" for good)
 *   categories: eschatology, pitn           (optional: tabs from feeds.json to show it in, besides Our Articles)
 *   keywords: seven spirits of God, Isaiah 11:2   (optional: search terms, carried into the article's structured data)
 *   searchTitle: How Did Noah Warn the World?   (optional: a shorter title for the browser tab, search results and previews; the
 *                                               page heading keeps the full title)
 *   updated: 2026-10-21                     (optional: last substantive edit; structured data dateModified)
 *   draft: true                             (optional: not published; rendered only as an unlisted preview at /drafts/<slug>/)
 *   ---
 *   Body in Markdown. **Bold**, *italic*, headings, lists, links, images, quotes.
 */
import { marked } from 'marked';
import { stripHtml, truncate, makeId } from './articles.js';
import { articleJsonLd, metaTags, shareBarHtml } from './seo.js';
import { pinActive } from './pins.js';
import { writerFor, bylineHtml, writerBoxHtml } from './writers.js';
import { anniversaryFor } from './anniversaries.js';

export const OWN_SOURCE = { id: 'ours', name: 'Glorious Anchor', category: 'ours', kind: 'article', featured: true, homepage: '/articles/' };

export function parseFrontMatter(text) {
  const m = String(text).replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: String(text) };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    else if (v === 'true') v = true;
    else if (v === 'false') v = false;
    meta[kv[1].toLowerCase()] = v;
  }
  return { meta, body: m[2] };
}

export function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'untitled';
}

export function slugFromFilename(name) {
  return slugify(name.replace(/\.(md|markdown)$/i, '').replace(/^\d{4}-\d{2}-\d{2}-/, ''));
}

function parseDate(meta, filename) {
  const raw = meta.date || (filename.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1];
  if (!raw) return null;
  const s = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00Z` : raw;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

/** The "## Questions this article answers" section as [{ question, answer }], for FAQ structured data. */
export function faqFromMarkdown(body) {
  const text = String(body);
  const start = text.search(/^##\s+Questions this article answers\s*$/m);
  if (start < 0) return [];
  let section = text.slice(text.indexOf('\n', start) + 1);
  const next = section.search(/^##\s/m);
  if (next >= 0) section = section.slice(0, next);
  const out = [];
  for (const chunk of section.split(/^###\s+/m).slice(1)) {
    const nl = chunk.indexOf('\n');
    const question = stripHtml(marked.parseInline(chunk.slice(0, nl < 0 ? undefined : nl).trim()));
    const answer = stripHtml(marked.parse(chunk.slice(nl < 0 ? chunk.length : nl + 1).trim(), { gfm: true })).replace(/\s+/g, ' ').trim();
    if (question && answer) out.push({ question, answer });
  }
  return out;
}

/** Turn one Markdown file into a post object (or null for invalid files). Drafts come back with draft: true and a /drafts/ URL. */
export function compilePost(filename, text, site, now = Date.now()) {
  const { meta, body } = parseFrontMatter(text);
  const draft = meta.draft === true;
  const html = marked.parse(body, { gfm: true, breaks: false });
  const title = stripHtml(meta.title || (body.match(/^#\s+(.+)$/m) || [])[1] || '');
  if (!title) return null;
  const slug = meta.slug ? slugify(meta.slug) : slugFromFilename(filename);
  const publishedAt = parseDate(meta, filename) ?? Date.now();
  const text_ = stripHtml(html);
  const summary = stripHtml(meta.summary || '') || truncate(text_, 200);
  let image = meta.image ? String(meta.image) : null;
  if (image && !/^https?:\/\//i.test(image)) image = `${site.url.replace(/\/$/, '')}/articles/${image.replace(/^\/?(articles\/)?/, '')}`;
  const words = text_.split(/\s+/).filter(Boolean).length;
  const keywords = String(meta.keywords || '').split(',').map((k) => k.trim()).filter(Boolean);
  const searchTitle = stripHtml(meta.searchtitle || meta.search_title || '') || null;
  const updatedAt = meta.updated ? Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(meta.updated) ? `${meta.updated}T12:00:00Z` : meta.updated) : NaN;
  // Search and answer engines: the closing "Questions this article answers" section becomes FAQ structured data, and
  // `about:` names the topics (Name|https://en.wikipedia.org/... pairs) so the article is tied to known entities.
  const faq = faqFromMarkdown(body);
  const about = String(meta.about || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [name, url] = x.split('|').map((y) => y.trim());
    return url ? { name, sameAs: url } : /^https?:/.test(name) ? { name: decodeURIComponent(name.split('/').pop()).replace(/_/g, ' '), sameAs: name } : { name };
  });
  // God's Generals: born/died (YYYY-MM-DD) feature the article on those days each year.
  const life = { ...(meta.born ? { born: String(meta.born) } : {}), ...(meta.died ? { died: String(meta.died) } : {}), ...(meta.person ? { person: stripHtml(String(meta.person)) } : {}) };
  const anniv = anniversaryFor(life, now);
  const categories = [...new Set(String(meta.categories || '').replace(/^\[|\]$/g, '').split(/[,\s]+/).map((c) => c.trim().toLowerCase()).filter((c) => c && c !== OWN_SOURCE.category))];
  return {
    slug, title, html, summary, image,
    ...(categories.length ? { categories } : {}),
    ...(keywords.length ? { keywords } : {}),
    ...(searchTitle ? { searchTitle } : {}),
    ...(Number.isNaN(updatedAt) ? {} : { updatedAt }),
    wordCount: words,
    ...(faq.length ? { faq } : {}),
    ...(about.length ? { about } : {}),
    ...life,
    ...(anniv ? { anniversary: anniv.label, anniversaryHeadline: anniv.headline, anniversaryAt: anniv.at } : {}),
    author: stripHtml(meta.author || site.name),
    publishedAt,
    pinned: pinActive(meta.pinned, publishedAt, now) || Boolean(anniv),
    readingMinutes: Math.max(1, Math.round(words / 220)),
    url: `${site.url.replace(/\/$/, '')}/${draft ? 'drafts' : 'articles'}/${slug}/`,
    path: `${draft ? 'drafts' : 'articles'}/${slug}/index.html`,
    ...(draft ? { draft: true } : {}),
  };
}

/** The aggregator card for a post. */
export function postToArticle(post, site) {
  const fallback = site?.url ? `${site.url.replace(/\/$/, '')}/assets/social.jpg` : null;
  return {
    id: makeId(post.url, post.title),
    title: post.title,
    url: post.url,
    summary: post.summary,
    image: post.image || fallback, // own articles always get a picture on the card
    author: post.author,
    publishedAt: post.publishedAt,
    ...(post.updatedAt ? { updatedAt: post.updatedAt } : {}),
    // The short search title doubles as the share text: a long headline pasted into a chat scrolls its start out of view.
    ...(post.searchTitle ? { shareTitle: post.searchTitle } : {}),
    ...(post.anniversary ? { anniversary: post.anniversary, anniversaryHeadline: post.anniversaryHeadline, anniversaryAt: post.anniversaryAt } : {}),
    kind: 'article',
    source: OWN_SOURCE.name,
    sourceId: OWN_SOURCE.id,
    sourceHome: OWN_SOURCE.homepage,
    category: OWN_SOURCE.category,
    ...(post.categories?.length ? { categories: [OWN_SOURCE.category, ...post.categories] } : {}),
    featured: true,
    pinned: post.pinned,
    internal: true,
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (t) => new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Fill the article page template. Placeholders: {{title}} {{description}} {{url}} {{image}} {{author}} {{date}} {{isoDate}} {{minutes}} {{body}} {{share}} {{more}} {{site}} {{verse}} {{robots}} {{draftBanner}} {{anniversaryLine}} {{writerBox}}. `writers` are the profiles from writers.json: an author who has one gets a linked byline and an "About the writer" box. */
export function renderPostPage(template, post, site, others, writers = []) {
  const writer = writerFor(post.author, writers);
  const more = others.filter((p) => p.slug !== post.slug).slice(0, 4)
    .map((p) => `<li><a href="../${esc(p.slug)}/">${esc(p.title)}</a> <span class="muted">${esc(fmtDate(p.publishedAt))}</span></li>`).join('');
  const vars = {
    title: esc(post.title), pageTitle: esc(post.searchTitle || post.title), description: esc(post.summary), url: esc(post.url), image: esc(post.image || ''),
    author: bylineHtml(post.author, writers), writerBox: writerBoxHtml(post.author, writers), date: esc(fmtDate(post.publishedAt)), isoDate: new Date(post.publishedAt).toISOString(),
    minutes: String(post.readingMinutes), body: post.html, more: more ? `<ul class="article__more">${more}</ul>` : '',
    site: esc(site.name), verse: esc(site.verse || ''),
    hero: post.image ? `<img class="article__hero" src="${esc(post.image)}" alt="${esc(post.title)}">` : '',
    meta: metaTags({ title: post.searchTitle || post.title, description: post.summary, url: post.url, image: post.image || `${site.url.replace(/\/$/, '')}/assets/social.jpg`, type: 'article', site,
      published: post.publishedAt, modified: post.updatedAt || post.publishedAt, author: post.author, tags: post.keywords }),
    jsonld: articleJsonLd(post, site, writer ? `${site.url.replace(/\/$/, '')}/writers/${writer.slug}/` : ''),
    share: post.draft ? '' : shareBarHtml({ url: post.url, title: post.searchTitle || post.title, summary: post.summary, site, label: 'Share this article' }),
    robots: post.draft ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">',
    anniversaryLine: post.anniversaryHeadline ? `<p class="article__eyebrow">${esc(post.anniversaryHeadline)}</p>` : '',
    draftBanner: post.draft ? `<div class="banner banner--draft" role="status"><strong>Draft preview.</strong> This article is not published: it is not listed anywhere, not in the feeds, and search engines are asked to ignore it. Read it through, then tell Claude to publish it or edit it in the admin and untick <em>Draft</em>.</div>` : '',
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

export function renderIndexPage(template, posts, site) {
  const items = posts.map((p) => `<li class="article-list__item"><a href="./${esc(p.slug)}/"><h2>${esc(p.title)}</h2></a><p class="muted">${esc(p.author)} · ${esc(fmtDate(p.publishedAt))} · ${p.readingMinutes} min read</p><p>${esc(p.summary)}</p></li>`).join('');
  const body = `<ul class="article-list">${items || '<li>Nothing published yet.</li>'}</ul>`;
  // The list uses the article template, minus the parts that only suit one article: the author and date line
  // (it would print empty separators), the "More from" heading (there is nothing more to list) and the header's
  // "All articles" link.
  template = template.replace(/[ \t]*<p class="article__meta">[\s\S]*?<\/p>\n?/, '').replace(/[ \t]*<h2>More from \{\{site\}\}<\/h2>\n?/, '')
    .replace('<a href="../">All articles</a>', ''); // on this page that link would point at the page above it, the headlines
  const vars = { title: `Articles from ${esc(site.name)}`, pageTitle: 'Our Articles', description: esc(`Original articles from ${site.name}.`), url: esc(`${site.url.replace(/\/$/, '')}/articles/`),
    author: '', date: '', isoDate: '', minutes: '', body, more: '', site: esc(site.name), verse: esc(site.verse || ''), hero: '', image: '',
    meta: metaTags({ title: `Articles from ${site.name}`, description: `Original articles from ${site.name}.`, url: `${site.url.replace(/\/$/, '')}/articles/`, image: `${site.url.replace(/\/$/, '')}/assets/social.jpg`, site }), jsonld: '' };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

export function renderFeed(posts, site) {
  const base = site.url.replace(/\/$/, '');
  const items = posts.map((p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${esc(p.url)}</link>
      <guid isPermaLink="true">${esc(p.url)}</guid>
      <pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>
      <dc:creator>${esc(p.author)}</dc:creator>
      <description>${esc(p.summary)}</description>${p.image ? `\n      <enclosure url="${esc(p.image)}" type="image/jpeg" length="0"/>` : ''}
      <content:encoded><![CDATA[${p.html.replace(/]]>/g, ']]]]><![CDATA[>')}]]></content:encoded>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(site.name)} — Articles</title>
    <link>${esc(base)}/articles/</link>
    <atom:link href="${esc(base)}/articles/feed.xml" rel="self" type="application/rss+xml"/>
    <description>${esc(`Original articles from ${site.name}.`)}</description>
    <language>en</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>
`;
}

/**
 * Search-readiness checks for an article: the things that decide how it shows in Google and in link previews.
 * Returns plain-language warnings (empty when the article is in good shape). Run by the build and shown in its log.
 */
export function seoWarnings(post) {
  const w = [];
  const title = post.searchTitle || post.title || '';
  if (title.length > 65) w.push(`title shown in search is ${title.length} characters; keep it under 65 (add a shorter "searchTitle" if the heading must stay long)`);
  if (!post.summary) w.push('no summary: search results and previews need one');
  else if (post.summary.length > 160) w.push(`summary is ${post.summary.length} characters; search engines cut it at about 155`);
  else if (post.summary.length < 70) w.push(`summary is only ${post.summary.length} characters; aim for 120 to 155`);
  if (!post.keywords?.length) w.push('no keywords: list the phrases people would search for');
  if (!post.image) w.push('no picture: cards and link previews fall back to the site image');
  const words = stripHtml(post.html || '').split(/\s+/).filter(Boolean).length;
  if (words < 300 && post.slug !== 'whats-new') w.push(`only ${words} words; articles under about 300 words rarely rank`);
  if (post.html && !/<h2|<h3/i.test(post.html) && words > 400) w.push('no subheadings: break the text with ## headings that use the key phrases');
  return w;
}
