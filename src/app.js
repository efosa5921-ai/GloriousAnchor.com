/* Glorious Anchor — client. Loads data/articles.json + data/meta.json and renders. */
(() => {
  'use strict';

  const PAGE = 36;
  const HERO_COUNT = 4;
  const $ = (sel) => document.querySelector(sel);
  const els = {
    cats: $('#cats'), status: $('#status'), hero: $('#hero'), grid: $('#grid'), empty: $('#empty'),
    more: $('#moreBtn'), sourceSel: $('#sourceSel'), sortSel: $('#sortSel'), q: $('#q'), searchForm: $('#searchForm'),
    savedBtn: $('#savedBtn'), savedCount: $('#savedCount'), themeBtn: $('#themeBtn'), footerMeta: $('#footerMeta'),
    tpl: $('#cardTpl'),
    customizeBtn: $('#customizeBtn'), mySetup: $('#mySetup'), mySetupBtn: $('#mySetupBtn'),
    picker: $('#picker'), pickerList: $('#pickerList'), pickerSearch: $('#pickerSearch'), pickerCount: $('#pickerCount'),
    pickerAll: $('#pickerAll'), pickerNone: $('#pickerNone'),
  };
  const MINE = 'mine';
  // Branded entry pages (/tv/, /radio/) are the same app served one folder down, opening on their own category.
  const metaContent = (name) => document.querySelector(`meta[name="${name}"]`)?.content || '';
  const BRAND = metaContent('ga-brand');
  const BASE = BRAND ? '../' : '';
  const HOME_CAT = metaContent('ga-category') || 'top';
  const SITE_TITLE = document.title;

  const state = {
    articles: [], meta: null, sourceMap: new Map(), category: HOME_CAT, source: '', sort: 'newest', query: '', showSaved: false, shown: PAGE,
    saved: loadJSON('ga:saved', {}),
    followed: new Set(loadJSON('ga:myfeed', [])),
  };
  function persistFollowed() { saveJSON('ga:myfeed', [...state.followed]); }

  function loadJSON(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
  function saveJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ } }

  /* ---------- Theme ---------- */
  function applyTheme(t) {
    if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
  }
  applyTheme(loadJSON('ga:theme', null));
  els.themeBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') ||
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next); saveJSON('ga:theme', next);
  });

  /* ---------- URL state ---------- */
  function readUrl() {
    const p = new URLSearchParams(location.search);
    state.category = p.get('c') || HOME_CAT;
    state.source = p.get('s') || '';
    state.query = (p.get('q') || '').trim();
    state.sort = ['source', 'news', 'video', 'audio', 'social'].includes(p.get('sort')) ? p.get('sort') : 'newest';
    state.showSaved = p.get('saved') === '1';
  }
  function writeUrl() {
    const p = new URLSearchParams();
    if (state.category !== HOME_CAT) p.set('c', state.category);
    if (state.source) p.set('s', state.source);
    if (state.query) p.set('q', state.query);
    if (state.sort !== 'newest') p.set('sort', state.sort);
    if (state.showSaved) p.set('saved', '1');
    const qs = p.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }

  /* ---------- Formatting ---------- */
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  function relTime(ts) {
    const diff = (ts - Date.now()) / 1000;
    const abs = Math.abs(diff);
    if (abs < 60) return 'just now';
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), 'day');
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  function escapeHtml(s) { return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function highlight(text, q) {
    if (!q) return escapeHtml(text);
    const terms = q.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!terms.length) return escapeHtml(text);
    const re = new RegExp(`(${terms.join('|')})`, 'gi');
    return text.split(re).map((part, i) => (i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part))).join('');
  }

  /* ---------- Filtering ---------- */
  function visibleArticles() {
    let list = state.articles;
    if (state.showSaved) list = list.filter((a) => state.saved[a.id]);
    else if (state.category === MINE) list = list.filter((a) => state.followed.has(a.sourceId));
    else if (state.category !== 'top') list = list.filter((a) => (a.categories || [a.category]).includes(state.category));
    else if (!state.query && !state.source) list = topMix(list);
    if (state.source) list = list.filter((a) => a.sourceId === state.source);
    if (['video', 'audio', 'social'].includes(state.sort)) list = list.filter((a) => (a.media || a.kind) === state.sort);
    else if (state.sort === 'news') list = list.filter((a) => a.kind === 'news' || a.kind === 'article');
    if (state.sort === 'newest' && !state.query && ['top', 'picks', 'ours'].includes(state.category)) {
      list = [...list.filter((a) => a.pinned), ...list.filter((a) => !a.pinned)];
    }
    if (state.query) {
      const terms = state.query.toLowerCase().split(/\s+/).filter(Boolean);
      list = list.filter((a) => {
        const hay = `${a.title} ${a.summary} ${a.source}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    }
    return list;
  }

  /**
   * "Top Stories" view: a time-sorted mix of everything, capped per source so one chatty feed,
   * channel or subreddit can't dominate the front page. Featured sources get more room.
   */
  const TOP_CAPS = { news: 5, article: 4, video: 3, audio: 2, social: 2, pick: 40 };
  // Apologetics (debates, rebuttals) has its own tab; on the front page it is held back so that news and teaching
  // for every believer lead: one item per apologetics source, a handful in all, and none before the first screenful.
  const APOLOGETICS = { perSource: 1, total: 4, after: 15, every: 6 };
  function isApologetics(a) {
    const cats = a.categories || [a.category];
    return cats.includes('apologetics') && !cats.includes('teaching') && !cats.includes('holyspirit') && !a.internal && !a.pinned;
  }
  function topMix(all) {
    const perSource = new Map();
    const out = [], held = [];
    for (const a of all) {
      const n = perSource.get(a.sourceId) || 0;
      const apol = isApologetics(a);
      const cap = apol ? APOLOGETICS.perSource : (TOP_CAPS[a.kind] || 4) * (a.featured ?? srcInfo(a).featured ? 2 : 1);
      if (n >= cap) continue;
      if (apol && held.length >= APOLOGETICS.total) continue;
      perSource.set(a.sourceId, n + 1);
      (apol ? held : out).push(a);
    }
    if (!held.length) return out;
    // Slot the held apologetics items in one at a time, spaced out, after the first screenful.
    const mixed = out.slice(0, APOLOGETICS.after);
    let i = APOLOGETICS.after, k = 0;
    while (i < out.length || k < held.length) {
      for (let j = 0; j < APOLOGETICS.every && i < out.length; j++) mixed.push(out[i++]);
      if (k < held.length) mixed.push(held[k++]);
    }
    return mixed;
  }

  /* ---------- Rendering ---------- */
  function allCategories() {
    const cats = [...state.meta.categories];
    cats.splice(1, 0, { id: MINE, label: 'My Feed' });
    return cats;
  }
  function renderCats() {
    els.cats.innerHTML = '';
    for (const c of allCategories()) {
      const b = document.createElement('button');
      b.className = 'cat'; b.textContent = c.label; b.dataset.id = c.id;
      if (c.id === MINE) {
        b.classList.add('cat--mine');
        b.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>');
      }
      b.setAttribute('aria-current', String(!state.showSaved && c.id === state.category));
      b.addEventListener('click', () => { state.category = c.id; state.showSaved = false; state.shown = PAGE; update(); });
      els.cats.appendChild(b);
    }
    const digest = document.createElement('a'); digest.className = 'cat cat--link cat--digest'; digest.href = `${BASE}digest/`; digest.textContent = '☀ Daily digest';
    const quiz = document.createElement('a'); quiz.className = 'cat cat--link'; quiz.href = `${BASE}quiz/`; quiz.textContent = '📖 Bible Quiz';
    const link = document.createElement('a'); link.className = 'cat cat--link'; link.href = `${BASE}church-finder/`; link.textContent = '⛪ Find a church';
    els.cats.append(digest, quiz, link);
  }
  function renderSources() {
    const byCat = state.category === 'top' ? state.meta.sources
      : state.category === MINE ? state.meta.sources.filter((s) => state.followed.has(s.id))
      : state.meta.sources.filter((s) => (s.categories || [s.category]).includes(state.category));
    const names = new Map();
    for (const s of byCat) if (!names.has(s.id)) names.set(s.id, s);
    const current = state.source;
    els.sourceSel.innerHTML = '<option value="">All sources</option>';
    const sorted = [...names.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    for (const s of sorted) {
      const o = document.createElement('option');
      o.value = s.id;
      const dup = sorted.filter((x) => x.name === s.name).length > 1;
      const catLabel = state.meta.categories.find((c) => c.id === s.category)?.label;
      o.textContent = dup && catLabel ? `${s.name} — ${catLabel}` : s.name;
      els.sourceSel.appendChild(o);
    }
    els.sourceSel.value = names.has(current) ? current : '';
    if (!names.has(current)) state.source = '';
  }

  const KIND_LABEL = { news: 'News', article: 'Article', video: 'Video', audio: 'Audio', social: 'Post', pick: 'Pick' };
  function fmtDuration(sec) {
    if (!sec) return '';
    const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
  }
  /** Third-party images go through a resizing proxy (set in feeds.json → site.imageProxy); our own files are served as-is. */
  function imgUrl(url, w) {
    const t = state.meta?.site?.imageProxy;
    if (!t || !url || url.startsWith(location.origin) || /^https?:\/\/gloriousanchor\.com\//.test(url)) return url;
    return t.replace(/\{url\}/g, encodeURIComponent(url)).replace('{w}', String(w));
  }
  const srcInfo = (a) => state.sourceMap.get(a.sourceId) || {};
  /** Cards without a picture get a branded cover: the source name on one of six gradients. Social posts keep their quote style. */
  function coverIndex(key = '') { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 6; }
  function showCover(node, a) {
    if (a.kind === 'social') { node.classList.add('card--noimg'); return; }
    const media = node.querySelector('.card__media');
    media.href = a.url; media.innerHTML = '';
    const cover = document.createElement('span'); cover.className = `cover cover--${coverIndex(a.sourceId || a.source)}`; cover.setAttribute('aria-hidden', 'true');
    cover.innerHTML = `<svg viewBox="0 0 32 32"><use href="${BASE}assets/anchor.svg#anchor"/></svg>`;
    const name = document.createElement('b'); name.textContent = a.source || ''; cover.appendChild(name);
    media.appendChild(cover); node.classList.add('card--cover');
  }
  function card(a, extraClass) {
    const node = els.tpl.content.firstElementChild.cloneNode(true);
    if (extraClass) node.classList.add(extraClass);
    node.classList.add(`card--${a.kind || 'news'}`);
    node.querySelector('.card__kind').textContent = KIND_LABEL[a.kind] || 'News';
    const media = node.querySelector('.card__media');
    const img = media.querySelector('img');
    if (a.image) {
      media.href = a.url; img.alt = '';
      const w = extraClass === 'lead' ? 960 : 480;
      const direct = a.image, viaProxy = imgUrl(direct, w);
      img.src = viaProxy;
      if (extraClass === 'lead') { img.loading = 'eager'; img.setAttribute('fetchpriority', 'high'); }
      img.addEventListener('error', () => { if (img.src !== direct) img.src = direct; else showCover(node, a); });
    } else showCover(node, a);
    const src = node.querySelector('.card__source');
    src.textContent = a.source;
    if (a.audio) {
      // Podcast episodes play right on the card; the player is created on first tap so nothing loads until asked.
      const row = document.createElement('div'); row.className = 'card__audio';
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'listen';
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><span>Listen</span>';
      const dur = document.createElement('span'); dur.className = 'card__duration'; dur.textContent = fmtDuration(a.duration);
      row.append(btn, dur);
      node.querySelector('.card__body').appendChild(row);
      const play = (e) => {
        e.preventDefault();
        if (row.querySelector('audio')) return;
        const player = document.createElement('audio'); player.controls = true; player.preload = 'none'; player.src = a.audio;
        btn.replaceWith(player); player.play().catch(() => {});
        for (const other of document.querySelectorAll('.card__audio audio')) if (other !== player) other.pause();
      };
      btn.addEventListener('click', play);
      if (a.image) media.addEventListener('click', play);
    }
    if (a.author && a.kind !== 'video' && a.author.toLowerCase() !== a.source.toLowerCase()) {
      const by = document.createElement('span'); by.className = 'card__author'; by.textContent = ` · ${a.author}`;
      src.after(by);
    }
    const t = node.querySelector('.card__time');
    // A substantively updated article of ours shows when it was updated, and ranks by that date in the slider.
    const updated = a.updatedAt && a.updatedAt > a.publishedAt;
    const when = updated ? a.updatedAt : a.publishedAt;
    t.dateTime = new Date(when).toISOString();
    if (updated) t.dataset.prefix = 'Updated ';
    t.textContent = (t.dataset.prefix || '') + relTime(when);
    t.title = updated ? `Updated ${new Date(when).toLocaleString()} · first published ${new Date(a.publishedAt).toLocaleString()}` : new Date(when).toLocaleString();
    const link = node.querySelector('.card__title a');
    // On a birthday or homegoing anniversary the headline says so.
    link.href = a.url; link.innerHTML = highlight(a.anniversary ? `${a.anniversaryHeadline}: ${a.title}` : a.title, state.query);
    if (a.internal) { link.removeAttribute('target'); media.removeAttribute('target'); }
    const sum = node.querySelector('.card__summary');
    if (a.summary) sum.innerHTML = highlight(a.summary, state.query); else sum.remove();
    if (a.note) { const n = document.createElement('p'); n.className = 'card__note'; n.innerHTML = highlight(a.note, state.query); node.querySelector('.card__body').appendChild(n); }
    if (a.pinned) { node.classList.add('card--pinned'); node.querySelector('.card__kind').textContent = a.internal ? 'Pinned' : 'Pinned pick'; }
    if (a.internal) node.querySelector('.card__kind').textContent = a.pinned ? 'Pinned' : 'Ours';
    // God's Generals on a birthday or homegoing anniversary: the chip says so and the card leads the slider for the day.
    if (a.anniversary) { node.classList.add('card--anniversary'); node.querySelector('.card__kind').textContent = a.anniversary; }
    node.querySelector('.share').addEventListener('click', (e) => share(a, e.currentTarget));
    const save = node.querySelector('.save');
    const setSaved = (on) => { save.setAttribute('aria-pressed', String(on)); save.title = on ? 'Remove from saved' : 'Save story'; };
    setSaved(Boolean(state.saved[a.id]));
    save.addEventListener('click', () => {
      if (state.saved[a.id]) delete state.saved[a.id]; else state.saved[a.id] = Date.now();
      saveJSON('ga:saved', state.saved); setSaved(Boolean(state.saved[a.id])); updateSavedBadge();
      if (state.showSaved) update();
    });
    return node;
  }

  /* ---------- Sharing ---------- */
  const SITE_URL = () => (state.meta?.site?.url || location.origin).replace(/\/$/, '');
  // Our own articles share under their short title (the one search engines and link previews show); stories keep theirs.
  function shareText(a) { return `${a.shareTitle || a.title}${a.internal ? '' : ` — ${a.source}`}`; }
  /** Stories are shared as gloriousanchor.com/s/<id>/: a branded preview card that forwards to the article. */
  function shareLink(a) { return a.internal ? a.url : `${SITE_URL()}/s/${encodeURIComponent(a.id)}/`; }
  function shareTargets(a) {
    const url = shareLink(a), text = shareText(a), via = `via ${state.meta?.site?.name || 'Glorious Anchor'}`;
    return [
      ['WhatsApp', `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}\n\n${via}`)}`],
      ['X', `https://twitter.com/intent/tweet?text=${encodeURIComponent(`${text} ${via}`)}&url=${encodeURIComponent(url)}`],
      ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`],
      ['Telegram', `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`${text}\n${via}`)}`],
      ['Email', `mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`${url}\n\n${via}`)}`],
    ];
  }
  let openMenu = null;
  function closeShare() { openMenu?.remove(); openMenu = null; }
  document.addEventListener('click', (e) => { if (openMenu && !openMenu.contains(e.target) && !e.target.closest('.share')) closeShare(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeShare(); });
  async function share(a, btn) {
    const text = shareText(a);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: a.title, text: `${text} — via ${state.meta?.site?.name || 'Glorious Anchor'}`, url: shareLink(a) }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    if (openMenu?.dataset.id === a.id) { closeShare(); return; }
    closeShare();
    const menu = document.createElement('div'); menu.className = 'share__menu'; menu.dataset.id = a.id; menu.setAttribute('role', 'menu');
    for (const [label, href] of shareTargets(a)) {
      const l = document.createElement('a'); l.href = href; l.textContent = label; l.target = '_blank'; l.rel = 'noopener'; l.setAttribute('role', 'menuitem');
      l.addEventListener('click', closeShare); menu.appendChild(l);
    }
    const copy = document.createElement('button'); copy.type = 'button'; copy.textContent = 'Copy link'; copy.setAttribute('role', 'menuitem');
    copy.addEventListener('click', async () => { const u = shareLink(a); try { await navigator.clipboard.writeText(u); copy.textContent = 'Copied!'; } catch { window.prompt('Copy this link', u); } setTimeout(closeShare, 900); });
    menu.appendChild(copy);
    (btn.closest('.card') || btn.parentElement).appendChild(menu); openMenu = menu; menu.querySelector('a').focus();
  }
  // The Harvest strip on the front page shares like a card: the same button, menu and share sheet.
  for (const btn of document.querySelectorAll('[data-harvest-share]')) btn.addEventListener('click', (e) => share({ id: 'harvest', title: btn.dataset.title, url: btn.dataset.url, internal: true }, e.currentTarget));

  /* ---------- The Harvest strip: live numbers ---------- */
  // The strip is baked into the page at build time, and the page itself is served from the device's cache first, so
  // the numbers are refreshed here from data/harvest.json (fresh when online) on every load and every 15 minutes.
  const fmtCount = (n) => { n = Number(n || 0); if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}m`; if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`; return String(n); };
  async function refreshHarvest() {
    const box = document.querySelector('.harvest-widget');
    if (!box) return;
    try {
      const res = await fetch(`${BASE}data/harvest.json`, { cache: 'no-cache' });
      if (!res.ok) return;
      const h = await res.json();
      const t = h.totals || {};
      const said = Number(t.left || 0) + Number(t.christ || 0);
      const reach = Object.values(h.channels || {}).reduce((n, c) => n + (c.subscribers || 0), 0);
      const nums = box.querySelectorAll('.harvest-widget__stat b');
      if (nums[0]) nums[0].textContent = fmtCount(said);
      if (nums[1]) nums[1].textContent = fmtCount(reach);
      if (nums[2]) nums[2].textContent = fmtCount(t.comments);
      const since = box.querySelector('.harvest-widget__since');
      if (since && h.startedAt) since.textContent = `since ${new Date(h.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
      const btn = box.querySelector('[data-harvest-share]');
      if (btn) btn.dataset.title = `The Harvest: ${fmtCount(said)} people have said they left Islam or found Christ${h.startedAt ? ` since ${since ? since.textContent.replace(/^since /, '') : ''}` : ''}, under the channels taking the gospel to Muslims`;
      if (h.updatedAt) box.title = `Counts updated ${new Date(h.updatedAt).toLocaleString()}`;
    } catch { /* offline: keep what the page came with */ }
  }
  refreshHarvest();
  setInterval(refreshHarvest, 15 * 60 * 1000);

  // Which of our articles leads right now: the choice moves on every two hours, so the front page keeps rotating
  // through them between visits, and the slider lets a reader flick through the rest.
  const SLOT_MS = 2 * 3600 * 1000, DAY_MS = 24 * 3600 * 1000;
  const SLIDER_DAYS = 30, SLIDER_MAX = 8;
  // Slides are newest first, counting a substantive update as new, and the slider always opens on the newest. While
  // the page stays open it moves on one slide every two hours. Articles older than SLIDER_DAYS leave the slider (they
  // stay in Our Articles).
  const recency = (a) => Math.max(a.anniversaryAt || 0, a.updatedAt || 0, a.publishedAt || 0);
  function writersSlider(ours) {
    const box = document.createElement('section'); box.className = 'slider lead'; box.setAttribute('aria-roledescription', 'carousel'); box.setAttribute('aria-label', 'From our writers');
    const head = document.createElement('div'); head.className = 'slider__head';
    head.innerHTML = '<span class="slider__label">From our writers</span><span class="slider__count"></span>';
    const track = document.createElement('div'); track.className = 'slider__track';
    ours.forEach((a, i) => { const slide = document.createElement('div'); slide.className = 'slider__slide'; slide.dataset.index = i; slide.setAttribute('role', 'group'); slide.setAttribute('aria-label', `${i + 1} of ${ours.length}`); slide.appendChild(card(a, 'lead')); track.appendChild(slide); });
    const prev = document.createElement('button'); prev.type = 'button'; prev.className = 'slider__nav slider__nav--prev'; prev.setAttribute('aria-label', 'Previous article'); prev.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const next = prev.cloneNode(true); next.className = 'slider__nav slider__nav--next'; next.setAttribute('aria-label', 'Next article'); next.querySelector('path').setAttribute('d', 'M9 6l6 6-6 6');
    const dots = document.createElement('div'); dots.className = 'slider__dots'; dots.setAttribute('role', 'tablist');
    ours.forEach((a, i) => { const d = document.createElement('button'); d.type = 'button'; d.className = 'slider__dot'; d.setAttribute('role', 'tab'); d.setAttribute('aria-label', a.title); d.addEventListener('click', () => go(i, true)); dots.appendChild(d); });
    let current = 0, slot = Math.floor(Date.now() / SLOT_MS);
    const paint = () => { [...dots.children].forEach((d, i) => d.setAttribute('aria-selected', String(i === current))); head.querySelector('.slider__count').textContent = `${current + 1} / ${ours.length}`; };
    const go = (i, smooth) => { current = (i + ours.length) % ours.length; track.scrollTo({ left: current * track.clientWidth, behavior: smooth ? 'smooth' : 'instant' }); paint(); };
    prev.addEventListener('click', () => go(current - 1, true)); next.addEventListener('click', () => go(current + 1, true));
    let t; track.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => { const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (i !== current && i >= 0 && i < ours.length) { current = i; paint(); } }, 80); }, { passive: true });
    box.append(head, track, prev, next, dots);
    paint();
    requestAnimationFrame(() => go(current, false));
    const tick = setInterval(() => { if (!box.isConnected) return clearInterval(tick); const now = Math.floor(Date.now() / SLOT_MS); if (now !== slot) { slot = now; go(current + 1, true); } }, 60000);
    return box;
  }

  function renderList(list) {
    els.hero.innerHTML = ''; els.grid.innerHTML = '';
    els.grid.classList.toggle('grid--grouped', state.sort === 'source');
    const useHero = state.sort === 'newest' && !state.query && !state.showSaved && list.length >= HERO_COUNT;
    let rest = list;
    if (useHero) {
      // On Top Stories the lead slot is a slider of our own articles, opening on the one for the current two-hour
      // slot. Elsewhere pinned items lead. The remaining hero slots prefer pinned items, then stories with pictures.
      // The slider draws on every own article, not the capped Top Stories list: an updated article or one on its
      // subject's anniversary may be older than the cap allows and must still lead.
      const ours = state.category === 'top'
        ? state.articles.filter((a) => a.internal && !/\/articles\/whats-new\/$/.test(a.url || '') && recency(a) > Date.now() - SLIDER_DAYS * DAY_MS)
          .sort((a, b) => recency(b) - recency(a)).slice(0, SLIDER_MAX)
        : [];
      const slider = ours.length >= 2;
      const inSlider = new Set(slider ? ours.map((a) => a.id) : []);
      const left = list.filter((a) => !inSlider.has(a.id));
      // On Top Stories the hero slots skip apologetics: those belong in their own tab, not the front window.
      const heroPool = state.category === 'top' ? left.filter((a) => !isApologetics(a)) : left;
      const pinnedFirst = heroPool.filter((a) => a.pinned);
      const strong = heroPool.filter((a) => !a.pinned && a.image && a.kind !== 'social');
      const withImg = heroPool.filter((a) => !a.pinned && a.image);
      const rest0 = heroPool.filter((a) => !a.pinned);
      const slots = slider ? HERO_COUNT - 1 : HERO_COUNT;
      const pool = strong.length + pinnedFirst.length >= slots ? strong : withImg.length + pinnedFirst.length >= slots ? withImg : rest0;
      const pick = [...pinnedFirst, ...pool].slice(0, slots);
      const picked = new Set(pick.map((a) => a.id));
      rest = list.filter((a) => !picked.has(a.id) && !inSlider.has(a.id));
      if (slider) els.hero.appendChild(writersSlider(ours));
      pick.forEach((a, i) => els.hero.appendChild(card(a, !slider && i === 0 ? 'lead' : 'side')));
    }
    els.hero.hidden = !useHero;

    const slice = rest.slice(0, state.shown);
    if (state.sort === 'source') {
      const groups = new Map();
      for (const a of slice) { if (!groups.has(a.sourceId)) groups.set(a.sourceId, []); groups.get(a.sourceId).push(a); }
      for (const [, items] of groups) {
        const sec = document.createElement('section'); sec.className = 'group';
        const head = document.createElement('div'); head.className = 'group__head';
        const h = document.createElement('h2'); h.textContent = items[0].source;
        head.appendChild(h);
        const home = items[0].sourceHome || srcInfo(items[0]).homepage;
        if (home) { const a = document.createElement('a'); a.href = home; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Visit site ↗'; head.appendChild(a); }
        head.appendChild(followButton(items[0].sourceId));
        const g = document.createElement('div'); g.className = 'grid';
        items.forEach((a) => g.appendChild(card(a)));
        sec.append(head, g); els.grid.appendChild(sec);
      }
    } else {
      const frag = document.createDocumentFragment();
      slice.forEach((a) => frag.appendChild(card(a)));
      els.grid.appendChild(frag);
    }
    const needsSetup = state.category === MINE && !state.showSaved && state.followed.size === 0;
    els.mySetup.hidden = !needsSetup;
    els.empty.hidden = list.length > 0 || needsSetup;
    els.more.hidden = rest.length <= state.shown;
    const label = state.showSaved ? 'saved' : state.query ? `matching “${state.query}”` : '';
    const noun = state.sort === 'video' ? ['video', 'videos'] : state.sort === 'audio' ? ['episode', 'episodes'] : state.sort === 'social' ? ['post', 'posts'] : ['item', 'items'];
    els.status.textContent = `${list.length.toLocaleString()} ${list.length === 1 ? noun[0] : noun[1]} ${label}`.trim() +
      (state.meta?.generatedAt ? ` · updated ${relTime(Date.parse(state.meta.generatedAt))}` : '');
  }

  function updateSavedBadge() {
    const n = Object.keys(state.saved).length;
    els.savedCount.textContent = String(n); els.savedCount.hidden = n === 0;
    els.savedBtn.setAttribute('aria-pressed', String(state.showSaved));
  }

  function update() {
    for (const b of els.cats.children) b.setAttribute('aria-current', String(!state.showSaved && b.dataset.id === state.category));
    els.customizeBtn.hidden = !(state.category === MINE && !state.showSaved && state.followed.size > 0);
    renderSources();
    els.sortSel.value = state.sort; els.q.value = state.query;
    updateSavedBadge();
    renderList(visibleArticles());
    writeUrl();
  }

  /* ---------- My Feed: follow + source picker ---------- */
  function followButton(sourceId) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'follow';
    const paint = () => { const on = state.followed.has(sourceId); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '✓ Following' : '+ Follow'; };
    paint();
    b.addEventListener('click', () => { if (state.followed.has(sourceId)) state.followed.delete(sourceId); else state.followed.add(sourceId); persistFollowed(); paint(); if (state.category === MINE) update(); });
    return b;
  }

  function buildPicker() {
    els.pickerList.innerHTML = '';
    const cats = state.meta.categories.filter((c) => c.id !== 'top');
    for (const c of cats) {
      const sources = state.meta.sources.filter((s) => s.category === c.id).sort((a, b) => a.name.localeCompare(b.name));
      if (!sources.length) continue;
      const g = document.createElement('section'); g.className = 'pgroup'; g.dataset.cat = c.id;
      const head = document.createElement('div'); head.className = 'pgroup__head';
      const h = document.createElement('h3'); h.textContent = c.label;
      const all = document.createElement('button'); all.type = 'button'; all.className = 'link'; all.dataset.toggle = c.id;
      head.append(h, all); g.appendChild(head);
      for (const s of sources) {
        const label = document.createElement('label'); label.className = 'pitem'; label.dataset.name = s.name.toLowerCase();
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = s.id; cb.checked = state.followed.has(s.id);
        cb.addEventListener('change', () => { if (cb.checked) state.followed.add(s.id); else state.followed.delete(s.id); persistFollowed(); paintPicker(); });
        const name = document.createElement('span'); name.className = 'pitem__name'; name.textContent = s.name;
        const kind = document.createElement('span'); kind.className = 'pitem__kind'; kind.textContent = KIND_LABEL[s.kind] || s.kind;
        label.append(cb, name, kind); g.appendChild(label);
      }
      els.pickerList.appendChild(g);
    }
    paintPicker();
  }
  function paintPicker() {
    const n = state.followed.size;
    els.pickerCount.textContent = n ? `${n} source${n === 1 ? '' : 's'} selected` : 'Nothing selected yet';
    for (const g of els.pickerList.querySelectorAll('.pgroup')) {
      const boxes = [...g.querySelectorAll('input')];
      const allOn = boxes.every((b) => b.checked);
      g.querySelector('[data-toggle]').textContent = allOn ? 'Deselect all' : 'Select all';
    }
  }
  function setGroup(catId, on) {
    for (const cb of els.pickerList.querySelectorAll(`.pgroup[data-cat="${catId}"] input`)) { cb.checked = on; if (on) state.followed.add(cb.value); else state.followed.delete(cb.value); }
    persistFollowed(); paintPicker();
  }
  function openPicker() {
    buildPicker();
    els.pickerSearch.value = ''; filterPicker('');
    if (typeof els.picker.showModal === 'function') els.picker.showModal(); else els.picker.setAttribute('open', '');
    els.pickerSearch.focus();
  }
  function filterPicker(q) {
    q = q.trim().toLowerCase();
    for (const g of els.pickerList.querySelectorAll('.pgroup')) {
      let visible = 0;
      for (const item of g.querySelectorAll('.pitem')) { const show = !q || item.dataset.name.includes(q); item.hidden = !show; if (show) visible++; }
      g.hidden = visible === 0;
    }
  }
  els.pickerList.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    if (!t) return;
    const boxes = [...els.pickerList.querySelectorAll(`.pgroup[data-cat="${t.dataset.toggle}"] input`)];
    setGroup(t.dataset.toggle, !boxes.every((b) => b.checked));
  });
  els.pickerAll.addEventListener('click', () => { for (const s of state.meta.sources) state.followed.add(s.id); for (const cb of els.pickerList.querySelectorAll('input')) cb.checked = true; persistFollowed(); paintPicker(); });
  els.pickerNone.addEventListener('click', () => { state.followed.clear(); for (const cb of els.pickerList.querySelectorAll('input')) cb.checked = false; persistFollowed(); paintPicker(); });
  els.pickerSearch.addEventListener('input', () => filterPicker(els.pickerSearch.value));
  els.picker.addEventListener('close', () => { state.category = MINE; state.showSaved = false; state.shown = PAGE; update(); });
  els.picker.addEventListener('click', (e) => { if (e.target === els.picker) els.picker.close(); });
  els.customizeBtn.addEventListener('click', openPicker);
  els.mySetupBtn.addEventListener('click', openPicker);

  /* ---------- Events ---------- */
  els.sourceSel.addEventListener('change', () => { state.source = els.sourceSel.value; state.shown = PAGE; update(); });
  els.sortSel.addEventListener('change', () => { state.sort = els.sortSel.value; state.shown = PAGE; update(); });
  els.more.addEventListener('click', () => { state.shown += PAGE; update(); });
  els.savedBtn.addEventListener('click', () => { state.showSaved = !state.showSaved; state.shown = PAGE; update(); });
  els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault(); state.query = els.q.value.trim(); state.shown = PAGE; update();
    // On a phone the box is folded away: with nothing typed the button opens it, and with something typed the keyboard gives way to the results.
    if (state.query) els.q.blur(); else { els.searchForm.classList.add('open'); els.q.focus(); }
  });
  let debounce;
  els.q.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => { state.query = els.q.value.trim(); state.shown = PAGE; update(); }, 220); });
  els.q.addEventListener('focus', () => els.searchForm.classList.add('open'));
  els.q.addEventListener('blur', () => { if (!els.q.value) els.searchForm.classList.remove('open'); });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); els.q.focus(); } });
  // Refresh relative timestamps once a minute.
  setInterval(() => { document.querySelectorAll('time.card__time').forEach((t) => { t.textContent = (t.dataset.prefix || '') + relTime(Date.parse(t.dateTime)); }); }, 60000);

  /* ---------- PWA: install prompt, offline notice, updates ---------- */
  let installEvent = null;
  const installBtn = $('#installBtn');
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; installBtn.hidden = false; });
  installBtn.addEventListener('click', async () => { if (!installEvent) return; installEvent.prompt(); await installEvent.userChoice; installEvent = null; installBtn.hidden = true; });
  window.addEventListener('appinstalled', () => { installBtn.hidden = true; });
  const offlineBanner = $('#offlineBanner');
  const paintOnline = () => { offlineBanner.hidden = navigator.onLine !== false; };
  window.addEventListener('online', paintOnline); window.addEventListener('offline', paintOnline); paintOnline();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register(`${BASE}sw.js`);
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          sw?.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) $('#updateBanner').hidden = false;
          });
        });
        $('#reloadBtn').addEventListener('click', () => { reg.waiting?.postMessage('skipWaiting'); location.reload(); });
      } catch (err) { console.warn('Service worker not registered', err); }
    });
  }

  /* ---------- Boot ---------- */
  function skeleton(n) {
    if (els.grid.querySelector('.card')) return; // pre-rendered headlines are already there; keep them until data loads
    els.grid.innerHTML = '';
    for (let i = 0; i < n; i++) { const c = els.tpl.content.firstElementChild.cloneNode(true); c.classList.add('skeleton'); c.querySelector('.save').remove(); c.querySelector('.share').remove(); els.grid.appendChild(c); }
  }

  const getJson = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  async function boot() {
    readUrl(); skeleton(9);
    try {
      // Stage 1: meta + a small "latest" slice so the page is usable in one short round trip.
      const full = getJson(`${BASE}data/articles.json`); full.catch(() => {}); // told about below, where it is awaited
      const [meta, latest] = await Promise.all([getJson(`${BASE}data/meta.json`), getJson(`${BASE}data/latest.json`).catch(() => null)]);
      state.meta = meta; state.sourceMap = new Map(meta.sources.map((s) => [s.id, s]));
      if (!allCategories().some((c) => c.id === state.category)) state.category = HOME_CAT;
      const needsFull = state.category !== 'top' || state.query || state.source || state.showSaved;
      state.articles = latest && !needsFull ? latest : await full;
      renderCats(); update();
      // Stage 2: the complete set for every tab and search, swapped in quietly.
      if (state.articles !== await full) { const all = await full; state.articles = all; update(); }
      const ok = meta.sourceStatus?.filter((s) => s.ok).length ?? 0;
      els.footerMeta.textContent = `Last refreshed ${new Date(meta.generatedAt).toLocaleString()} · ${ok}/${meta.sourceStatus?.length ?? 0} feeds live · ${state.articles.length.toLocaleString()} items`;
      if (meta.site?.verse) $('#footerVerse').textContent = meta.site.verse;
      if (meta.site?.contactEmail) { const c = $('#contactLink'); c.href = `mailto:${meta.site.contactEmail}`; c.hidden = false; }
      document.title = state.query ? `“${state.query}” — ${BRAND ? SITE_TITLE.split(' — ')[0] : 'Glorious Anchor'}` : SITE_TITLE;
    } catch (err) {
      // Whatever is already on the page stays there to be read; only the grey placeholders go.
      for (const c of els.grid.querySelectorAll('.skeleton')) c.remove();
      els.status.textContent = 'The latest headlines did not load. Please check your internet connection. ';
      const again = document.createElement('button'); again.type = 'button'; again.className = 'link'; again.textContent = 'Try again';
      again.addEventListener('click', () => { els.status.textContent = 'Loading headlines…'; boot(); });
      els.status.append(again);
      console.error(err);
    }
  }
  boot();
})();
