/**
 * Trending topics on X, used to tag our own posts.
 *
 * A trend becomes a hashtag on a post only when it belongs there: either it is plainly about the faith ("Jesus",
 * "#PraiseGod", "Holy Spirit", "Merry Christmas") or every word of it is about the very thing the post is about
 * (a post on Nigeria may carry #Nigeria while Nigeria trends). Anything else is left alone: tagging a post with an
 * unrelated trend is spam, and X penalises it.
 */

/** Words that make a trend a faith trend on their own. */
const CORE = new Set(`jesus christ god lord bible scripture scriptures gospel church prayer prayers pray praying faith
  christian christians christianity worship amen hallelujah halleluyah yahweh jehovah adonai maranatha hosanna psalm psalms`.split(/\s+/));
/** Seasons of the church year: faith trends, but they go on a post only when the post is about that season. */
const SEASON = new Set('christmas xmas easter advent pentecost lent nativity'.split(' '));
const SEASON_PHRASES = ['holy week', 'good friday', 'palm sunday', 'ash wednesday', 'watch night', 'crossover night'];
/** Two-word ideas that are faith trends although neither word is on its own. */
const CORE_PHRASES = ['holy spirit', 'holy ghost', 'holy bible', 'holy communion', 'holy trinity', 'sunday service', 'born again',
  'new testament', 'old testament'];
/** Words that may stand beside a faith word without changing what the trend is about ("Thank You Jesus", "God Is Good"). */
const FILLER = new Set(`is the of in for to a and my our your you we us me i be with on at his he him thy thee o oh all
  day days night eve week sunday morning today time season happy merry blessed bless blessing blessings thank thanks
  thankful grateful praise glory king kings love loves good great faithful alive risen saves saved saviour savior son
  word verse study service spirit ghost name power mercy grace peace joy hope heaven holy pastor messiah emmanuel
  immanuel revival salvation born again year new has been will shall am are reigns lives wins first only alone
  over above more trust believe follow worthy communion trinity friday palm ash wednesday testament old watch crossover`.split(/\s+/));
/** Everyday words in a headline that say nothing about its subject, so a trend may not ride on them. */
const COMMON = new Set(`this that with from have what when where your will they their them about after before into over
  more than been were said says does make made just like most some many much very also here there then only even
  still back down week year years news today every other these those being would could should which while under
  again against between through during first last next live watch video story stories people world church points
  part help well lives full open free best right left long high great good little three four five seven eight nine
  monday tuesday wednesday thursday friday saturday sunday january february march april june july august september
  october november december state states united kingdom city north south east west president minister court supreme
  government house street university school national international network apostle bishop reverend prophet saint
  queen prince princess general chief doctor glorious anchor gain`.split(/\s+/));

const lower = (s) => String(s || '').toLowerCase();

/** Split a trend into its words: "#JesusIsLord" → Jesus, Is, Lord; "Psalm 91" → Psalm, 91. */
export function trendWords(name) {
  return String(name || '').replace(/^#/, '').normalize('NFKC')
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replace(/(\p{L})(\d)/gu, '$1 $2').replace(/(\d)(\p{L})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Break a run-together hashtag ("jesusislord") into known words, or null when it cannot be done. */
function segment(word, known) {
  const n = word.length;
  if (n > 40) return null;
  const best = new Array(n + 1).fill(null);
  best[0] = [];
  for (let i = 0; i < n; i++) {
    if (!best[i]) continue;
    for (let j = i + 1; j <= n; j++) {
      const piece = word.slice(i, j);
      if (piece.length < 2 || !known(piece)) continue;
      if (!best[j] || best[i].length + 1 < best[j].length) best[j] = [...best[i], piece];
    }
  }
  return best[n];
}

/**
 * The names a post is about: words written with a capital in the middle of a sentence of its summary (or of a
 * headline written in sentence case), such as Nigeria, Beijing or Trump. Everyday words never count, so a trend
 * cannot ride on "land", "year" or "points".
 */
export function subjectWords(a) {
  const out = new Set();
  const lowerSeen = new Set();
  const texts = [a.summary, a.title, a.shareTitle].filter(Boolean).map(String);
  for (const text of texts) {
    const words = text.split(/\s+/).filter(Boolean);
    const capped = words.filter((w) => /^[^\p{L}]*\p{Lu}/u.test(w)).length;
    const sentenceCase = words.length >= 4 && capped / words.length < 0.6;
    for (const sentence of text.split(/(?<=[.!?:;])\s+|\n+/)) {
      trendWords(sentence).forEach((w, i) => {
        const key = lower(w);
        if (!/^\p{Lu}/u.test(w)) { lowerSeen.add(key); return; }
        if (i === 0 || !sentenceCase) return;
        if (key.length >= 4 && !/\d/.test(key) && !COMMON.has(key) && !FILLER.has(key)) out.add(key);
      });
    }
  }
  for (const w of lowerSeen) out.delete(w);
  return out;
}

/**
 * Why a trend fits: 'subject' (it names what the post is about), 'faith' (a faith trend for any day), 'season' (a faith
 * trend for a season the post is not about), or null (it does not fit). Pass no subject words to ask only whether it
 * is a faith trend.
 */
export function trendFit(name, subject = new Set()) {
  const known = (w) => CORE.has(w) || SEASON.has(w) || FILLER.has(w) || subject.has(w) || /^\d+$/.test(w);
  let words = trendWords(name).map(lower);
  if (!words.length || words.length > 6) return null;
  if (String(name).trim().startsWith('#')) words = words.flatMap((w) => (known(w) ? [w] : segment(w, known) || [w]));
  if (!words.every(known)) return null;
  if (words.some((w) => subject.has(w))) return 'subject';
  const joined = ` ${words.join(' ')} `;
  if (words.some((w) => SEASON.has(w)) || SEASON_PHRASES.some((p) => joined.includes(` ${p} `))) return 'season';
  if (words.some((w) => CORE.has(w)) || CORE_PHRASES.some((p) => joined.includes(` ${p} `))) return 'faith';
  return null;
}

/** "Holy Spirit" → "#HolySpirit"; "#PraiseGod" stays as it is. Empty when nothing usable is left. */
export function hashtag(name) {
  const raw = String(name || '').trim();
  const clean = (s) => s.replace(/[^\p{L}\p{N}_]/gu, '');
  const body = raw.startsWith('#') ? clean(raw)
    : raw.split(/[^\p{L}\p{N}_]+/u).filter(Boolean).map((w) => (/\p{Lu}/u.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join('');
  return body && !/^\d+$/.test(body) && body.length <= 30 ? `#${body}` : '';
}

/** The faith trends in a list, busiest first, each once. */
export function faithTrends(trends) {
  const seen = new Set();
  return [...trends].filter((t) => trendFit(t.name))
    .sort((a, b) => (b.count || 0) - (a.count || 0))
    .filter((t) => { const k = lower(hashtag(t.name)); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * Up to `max` hashtags for one post: trends that name its subject first, then at most one everyday faith trend, the
 * busiest first. A season's trend ("Merry Christmas") is used only on a post about that season.
 */
export function pickTags(a, trends, { max = 2 } = {}) {
  if (!Array.isArray(trends) || !trends.length || max <= 0) return [];
  const subject = subjectWords(a);
  const title = lower(`${a.shareTitle || ''} ${a.title || ''}`);
  const said = new Set(trendWords(`${title} ${a.summary || ''}`).map(lower).filter((w) => w.length >= 4));
  const scored = [];
  trends.forEach((t, i) => {
    const fit = trendFit(t.name, subject);
    const tag = fit && hashtag(t.name);
    if (!tag || title.includes(lower(tag))) return;
    const words = trendWords(t.name).map(lower);
    const echoes = words.filter((w) => w.length >= 4).every((w) => said.has(w)) && words.some((w) => w.length >= 4);
    // A season's trend goes only on a post that speaks of that season.
    if (fit === 'season' && !echoes && !words.some((w) => SEASON.has(w) && said.has(w))) return;
    // 0: names the post's subject; 1: a faith trend in the post's own words; 2: any other faith trend.
    const rank = fit === 'subject' ? 0 : fit === 'season' || echoes ? 1 : 2;
    scored.push({ tag, rank, count: t.count || 0, i });
  });
  scored.sort((x, y) => x.rank - y.rank || y.count - x.count || x.i - y.i);
  const out = [];
  let general = 0;
  for (const s of scored) {
    if (out.some((t) => lower(t) === lower(s.tag)) || (s.rank === 2 && general >= 1)) continue;
    out.push(s.tag);
    if (s.rank === 2) general++;
    if (out.length >= max) break;
  }
  return out;
}

/** An app-only token for X's read endpoints, from the same key and secret the site already posts with. */
export async function xBearer({ key, secret, bearer, fetchImpl = fetch }) {
  if (bearer) return bearer;
  if (!key || !secret) throw new Error('no X key and secret set');
  const basic = Buffer.from(`${encodeURIComponent(key)}:${encodeURIComponent(secret)}`).toString('base64');
  const res = await fetchImpl('https://api.x.com/oauth2/token', {
    method: 'POST', body: 'grant_type=client_credentials',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
  });
  if (!res.ok) throw new Error(`X token ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const token = (await res.json()).access_token;
  if (!token) throw new Error('X token: none returned');
  return token;
}

/**
 * What is trending in each place (a WOEID: 1 is worldwide). One request per place, never retried: X bills each one.
 * Returns [{ name, count, place }]; a place that fails is skipped and reported through `warn`.
 */
export async function fetchTrends({ places = [1], key, secret, bearer, fetchImpl = fetch, warn = () => {} }) {
  const token = await xBearer({ key, secret, bearer, fetchImpl });
  const out = [];
  for (const place of places.slice(0, 6)) {
    try {
      const res = await fetchImpl(`https://api.x.com/2/trends/by/woeid/${encodeURIComponent(place)}?max_trends=50`, { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 160)}`);
      for (const t of (await res.json()).data || []) if (t.trend_name) out.push({ name: t.trend_name, count: Number(t.tweet_count) || 0, place });
    } catch (err) { warn(`X trends for place ${place}: ${err.message}`); }
  }
  return out;
}
