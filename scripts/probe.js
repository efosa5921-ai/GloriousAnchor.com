#!/usr/bin/env node
/**
 * Diagnostic: fetch a URL the way the build does and print what came back.
 *   node scripts/probe.js https://example.com/feed/
 *   node scripts/probe.js @somehandle          (YouTube handle → shows how it resolves)
 *   node scripts/probe.js https://www.youtube.com/watch?v=ID   (prints the video's details, description and caption transcript)
 * Run it from GitHub Actions (workflow "Probe a feed") to see what a publisher serves to GitHub's IP range.
 */
import Parser from 'rss-parser';
import { channelIdFromHtml, feedLinksFromHtml, YT_FEED } from './lib/sources.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
let target = process.argv[2];
if (!target) { console.error('usage: node scripts/probe.js <url | @youtubehandle | podcast:<search terms>> [more targets...]'); process.exit(1); }

// Several targets at once (space-separated, in one workflow input): one short line each, for checking a batch of
// candidate sources. A target "podcast:Some Show" looks the show up in Apple's podcast directory and prints its feed URL.
const targets = process.argv.slice(2).join(' ').split(/\s+/).filter(Boolean);
// A target "ytapi:<resource>?<params>" calls the YouTube Data API with the YOUTUBE_API_KEY secret and prints the answer
// (key redacted), e.g. ytapi:videos?part=snippet,status,liveStreamingDetails&id=VIDEOID
if (targets.length === 1 && targets[0].startsWith('ytapi:')) {
  const key = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!key) { console.log('ytapi: no YOUTUBE_API_KEY in this run'); process.exit(0); }
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${targets[0].slice(6)}&key=${key}`);
  const text = (await res.text()).split(key).join('[key]');
  console.log(`ytapi ${res.status}:\n` + text.slice(0, 12000));
  process.exit(0);
}
// "json:<url>" prints up to 12,000 characters of any URL's body (for JSON APIs such as api.fxtwitter.com);
// "img:<url>" prints an image as base64 so a frame or thumbnail can be looked at where the image host is unreachable.
// "web:<url>" asks as a visitor's browser on our site would (browser user agent, our Origin) and prints the status,
// the time taken, whether the answer may be read from our pages (CORS) and its first 500 characters. For checking
// the public map services the church finder depends on. Several may be given at once.
if (targets.every((t) => t.startsWith('web:'))) {
  for (const t of targets) {
    const url = t.slice(4), started = Date.now();
    // head-bytes: for a large file, ask only for its length (shows which version of a file the site is serving)
    if (url.endsWith('.mp4')) {
      try { const h = await fetch(url, { method: 'HEAD', headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(40000) }); console.log(`web ${h.status} length=${h.headers.get('content-length')} modified=${h.headers.get('last-modified')} ${url}`); }
      catch (err) { console.log(`web FAILED after ${Date.now() - started} ms: ${err.name} ${err.message} ${url}`); }
      continue;
    }
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', origin: 'https://gloriousanchor.com', referer: 'https://gloriousanchor.com/', accept: '*/*' }, signal: AbortSignal.timeout(40000) });
      const text = await res.text();
      console.log(`web ${res.status} ${Date.now() - started} ms cors=${res.headers.get('access-control-allow-origin') || 'none'} type=${res.headers.get('content-type') || ''} bytes=${text.length} items=${(() => { try { const j = JSON.parse(text); return (j.features || j.elements || j).length; } catch { return '?'; } })()} ${new URL(url).host}${new URL(url).pathname}\n  ${text.slice(0, 500).replace(/\s+/g, ' ')}`);
    } catch (err) { console.log(`web FAILED after ${Date.now() - started} ms: ${err.name} ${err.message} ${new URL(url).host}`); }
  }
  process.exit(0);
}
if (targets.every((t) => /^(json|img):/.test(t))) {
  // Several json: targets may be given at once (one per line of output, a second apart, for rate-limited APIs).
  let out = '';
  for (const t of targets) {
    const mode = t.slice(0, t.indexOf(':'));
    const url = t.slice(mode.length + 1);
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GloriousAnchorBot/1.0; +https://gloriousanchor.com)' } });
    out += `${mode} ${res.status} ${res.headers.get('content-type') || ''} ${targets.length > 1 ? url : ''}\n`;
    if (mode === 'json') out += (await res.text()).slice(0, 12000) + '\n';
    else { const b64 = Buffer.from(await res.arrayBuffer()).toString('base64'); out += `base64 ${b64.length} chars\n` + (b64.match(/.{1,1000}/g) || []).join('\n') + '\n'; }
    if (targets.length > 1) await new Promise((r) => setTimeout(r, 1100));
  }
  // Let stdout drain before exiting: process.exit() right after console.log drops output beyond the pipe buffer.
  process.stdout.write(out, () => process.exit(0));
  await new Promise(() => {});
}
if (targets.length > 1 || targets[0].startsWith('podcast:')) {
  const brief = async (t) => {
    try {
      if (t.startsWith('podcast:')) {
        const term = t.slice(8).replace(/[+_]/g, ' ');
        const res = await fetch(`https://itunes.apple.com/search?media=podcast&limit=3&term=${encodeURIComponent(term)}`);
        const json = await res.json();
        return `${t}: ` + ((json.results || []).map((r) => `"${r.collectionName}" by ${r.artistName} → ${r.feedUrl}`).join(' | ') || 'no results');
      }
      if (t.startsWith('@')) {
        const res = await fetch(`https://www.youtube.com/${t}`, { headers: { 'User-Agent': UA } });
        const body = await res.text();
        const id = channelIdFromHtml(body);
        return `${t}: ${res.status} title="${body.match(/<title>([^<]*)<\/title>/)?.[1] || ''}" channel=${id || 'unresolved'} canonical=${body.match(/<link rel="canonical" href="([^"]+)"/)?.[1] || ''}`;
      }
      const res = await fetch(t, { redirect: 'follow', headers: { 'User-Agent': UA } });
      const body = await res.text();
      try {
        const feed = await new Parser().parseString(body);
        return `${t}: ${res.status} FEED title="${feed.title}" items=${feed.items?.length ?? 0} latest=${feed.items?.[0]?.isoDate || feed.items?.[0]?.pubDate || ''}`;
      } catch {
        return `${t}: ${res.status} page title="${body.match(/<title>([^<]*)<\/title>/)?.[1]?.trim().slice(0, 80) || ''}" feeds=${JSON.stringify(feedLinksFromHtml(body, t).slice(0, 4))}`;
      }
    } catch (err) { return `${t}: ERROR ${String(err.message).split('\n')[0]}`; }
  };
  for (const line of await Promise.all(targets.map(brief))) console.log(line);
  process.exit(0);
}

// A target that never answers or refuses the connection is a result to report, not a crash: give up after 40 seconds,
// print why, and end the run green, so the probe's own failures don't read as problems with the site.
async function get(url) {
  const t0 = Date.now();
  let res, body, ttfb;
  try {
    res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(40000), headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, text/html;q=0.8, */*;q=0.7', 'Accept-Encoding': 'gzip, br' } });
    ttfb = Date.now() - t0;
    body = await res.text();
  } catch (err) {
    const why = err.name === 'TimeoutError' ? 'no answer within 40 seconds' : `${err.name}: ${String(err.cause?.code || err.cause?.message || err.message).split('\n')[0]}`;
    console.log(`\n=== ${url}\nUNREACHABLE after ${Date.now() - t0} ms (${why})`);
    process.exit(0);
  }
  console.log(`\n=== ${url}`);
  console.log(`status: ${res.status} ${res.statusText}  final url: ${res.url}  ttfb: ${ttfb} ms  total: ${Date.now() - t0} ms  content-encoding: ${res.headers.get('content-encoding') || 'none'}`);
  for (const h of ['content-type', 'server', 'cf-ray', 'x-cache', 'cache-control', 'content-length']) if (res.headers.get(h)) console.log(`${h}: ${res.headers.get(h)}`);
  console.log(`body: ${body.length} chars`);
  return { res, body };
}

if (target.startsWith('@')) {
  const { body } = await get(`https://www.youtube.com/${target}`);
  const ids = {};
  for (const m of body.matchAll(/UC[0-9A-Za-z_-]{22}/g)) ids[m[0]] = (ids[m[0]] || 0) + 1;
  console.log('channel ids seen (count):', Object.entries(ids).sort((a, b) => b[1] - a[1]).slice(0, 8));
  console.log('canonical:', body.match(/<link rel="canonical" href="([^"]+)"/)?.[1]);
  console.log('<title>:', body.match(/<title>([^<]*)<\/title>/)?.[1]);
  const id = channelIdFromHtml(body);
  console.log('resolver picks:', id);
  if (id) target = YT_FEED + id; else process.exit(0);
}

const { body } = await get(target);
console.log('--- first 700 chars ---\n' + body.slice(0, 700).replace(/\s+/g, ' ') + '\n---');
// A YouTube watch page: print the video's details, description and caption transcript so a video can be checked.
if (/youtube\.com\/watch|youtu\.be\//.test(target) && body.includes('ytInitialPlayerResponse')) await youtubeDetails(body);

function jsonAfter(hay, marker) {
  const start = hay.indexOf(marker);
  if (start < 0) return null;
  let i = hay.indexOf('{', start), depth = 0, inStr = false, esc = false;
  for (let j = i; j < hay.length; j++) {
    const c = hay[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(hay.slice(i, j + 1)); } catch { return null; } }
  }
  return null;
}

// With the YOUTUBE_API_KEY secret, ask the Data API for the video's and channel's official records (public data only;
// caption text cannot be downloaded this way, only listed). Costs a few quota units.
async function youtubeApiDetails(videoId) {
  const key = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!key || !videoId) return;
  const api = async (path) => { const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${key}`); return [r.status, await r.json()]; };
  try {
    const [st, v] = await api(`videos?part=snippet,contentDetails,statistics,status&id=${videoId}`);
    const it = v.items?.[0];
    if (!it) { console.log(`--- youtube data api --- videos.list ${st}: ${JSON.stringify(v).slice(0, 300)}`); return; }
    const sn = it.snippet, cd = it.contentDetails, stt = it.statistics, stat = it.status;
    console.log(`--- youtube data api ---\ntitle: ${sn.title}\nchannel: ${sn.channelTitle} (${sn.channelId})\npublished: ${sn.publishedAt}  duration: ${cd.duration}  views: ${stt.viewCount}  likes: ${stt.likeCount}  comments: ${stt.commentCount}\ncategoryId: ${sn.categoryId}  language: ${sn.defaultLanguage || sn.defaultAudioLanguage || ''}  licensed: ${cd.licensedContent}  madeForKids: ${stat.madeForKids}  privacy: ${stat.privacyStatus}`);
    if (sn.tags?.length) console.log('tags:', sn.tags.slice(0, 30).join(', '));
    console.log('description:\n' + (sn.description || '').slice(0, 3000) + '\n---');
    const [, c] = await api(`channels?part=snippet,statistics,brandingSettings&id=${sn.channelId}`);
    const ch = c.items?.[0];
    if (ch) console.log(`channel: ${ch.snippet.title}  handle: ${ch.snippet.customUrl || ''}  created: ${ch.snippet.publishedAt}  country: ${ch.snippet.country || ch.brandingSettings?.channel?.country || ''}  subscribers: ${ch.statistics.subscriberCount}  videos: ${ch.statistics.videoCount}  views: ${ch.statistics.viewCount}\nchannel description:\n${(ch.snippet.description || '').slice(0, 2000)}\n---`);
    const [, caps] = await api(`captions?part=snippet&videoId=${videoId}`);
    console.log('caption tracks (api):', (caps.items || []).map((t) => `${t.snippet.language}/${t.snippet.trackKind}${t.snippet.isAutoSynced ? '/auto' : ''}`).join(', ') || (caps.error ? `error ${caps.error.code}` : 'none'));
  } catch (err) { console.log('youtube data api failed:', String(err.message).split('\n')[0]); }
}

async function youtubeDetails(html) {
  const pr = jsonAfter(html, 'ytInitialPlayerResponse = ');
  if (!pr) { console.log('youtube: could not parse ytInitialPlayerResponse'); return; }
  await youtubeApiDetails(target.match(/[?&]v=([\w-]{11})/)?.[1] || target.match(/youtu\.be\/([\w-]{11})/)?.[1]);
  const d = pr.videoDetails || {}, mf = pr.microformat?.playerMicroformatRenderer || {};
  console.log(`--- youtube video ---\ntitle: ${d.title}\nchannel: ${d.author} (${d.channelId})\nlength: ${d.lengthSeconds}s  views: ${d.viewCount}  published: ${mf.publishDate || ''}  uploaded: ${mf.uploadDate || ''}  category: ${mf.category || ''}`);
  if (d.keywords?.length) console.log('keywords:', d.keywords.slice(0, 30).join(', '));
  console.log('description:\n' + (d.shortDescription || '').slice(0, 2500) + '\n---');
  const tracks = pr.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  console.log('caption tracks:', tracks.map((t) => `${t.languageCode}${t.kind ? '/' + t.kind : ''}`).join(', ') || 'none');
  const track = tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') || tracks.find((t) => t.languageCode?.startsWith('en')) || tracks[0];
  if (!track) return;
  try {
    const res = await fetch(track.baseUrl + '&fmt=json3', { headers: { 'User-Agent': UA } });
    const json = await res.json();
    const text = (json.events || []).flatMap((e) => (e.segs || []).map((s) => s.utf8)).join('').replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
    console.log(`--- transcript (${track.languageCode}${track.kind ? '/' + track.kind : ''}, ${text.length} chars) ---\n` + text.slice(0, 20000) + '\n---');
  } catch (err) { console.log('transcript fetch failed:', String(err.message).split('\n')[0]); }
}
// Social/preview metadata and any image or video URLs the page names: handy for finding a thumbnail.
for (const m of body.matchAll(/<meta[^>]+(?:property|name)=["'](?:og|twitter):[^"']+["'][^>]*>/gi)) console.log('meta:', m[0].replace(/\s+/g, ' ').slice(0, 300));
const media = new Set();
for (const m of body.matchAll(/https?:\\?\/\\?\/(?:pbs\.twimg\.com|video\.twimg\.com|i\.ytimg\.com)[^"'\s<>\\]+/g)) media.add(m[0].replace(/\\\//g, '/'));
for (const m of body.matchAll(/"(?:media_url_https|thumbnail_url|poster|url)":"(https?:[^"]+\.(?:jpg|jpeg|png|webp|mp4)[^"]*)"/g)) media.add(m[1].replace(/\\\//g, '/'));
if (media.size) console.log('media urls:\n  ' + [...media].slice(0, 40).join('\n  '));
try {
  const feed = await new Parser().parseString(body);
  console.log(`parsed as feed: title="${feed.title}" items=${feed.items?.length ?? 0}`);
  for (const it of (feed.items || []).slice(0, 8)) console.log(`  - ${it.isoDate || it.pubDate || ''} ${it.title} ${it.link || ''}`);
} catch (err) {
  console.log('not a feed:', String(err.message).split('\n')[0]);
  const links = feedLinksFromHtml(body, target);
  console.log('advertised feed links:', links.length ? links : 'none');
  // Readable text of the page (headline, dates and paragraphs), so a story can be checked against its source.
  const scope = body.match(/<article[\s\S]*?<\/article>/i)?.[0] || body;
  const text = [...scope.matchAll(/<(h1|h2|h3|p|time|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(m => m[2].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '\u2019').replace(/&#8220;|&ldquo;/g, '\u201c').replace(/&#8221;|&rdquo;/g, '\u201d').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim())
    .filter(t => t.length > 2);
  if (text.length) console.log('--- page text ---\n' + text.join('\n').slice(0, 12000) + '\n---');
}
