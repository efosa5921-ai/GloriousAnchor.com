/**
 * The Prayer Room bridge: a small Cloudflare Worker between the members' page, Zoom and Firestore.
 *
 *   POST /join           a signed-in member asks for their personal link to the Prayer Room
 *   POST /forget         a member who is deleting their account asks us to remove what the room holds about them
 *   POST /zoom/webhook   Zoom tells us who joined and left, and when the room opened and closed
 *   every 10 minutes     upkeep: keep the room's dates renewed, and put right anything a lost message left wrong
 *   every 2 minutes      switch off members' links whose few minutes have passed
 *
 * It keeps nothing itself. Members' details and attendance live in Firestore, which it reaches by signing in as one
 * ordinary account (the "bridge" account) that firestore.rules allows to write the room's records. A member is
 * recognised by reading their own profile with the sign-in token their browser sends: Firestore checks the token.
 *
 * Only Web APIs are used (fetch, crypto.subtle), so the same file runs on Cloudflare and under Node in the tests.
 * Settings come from `env`: see bridge/wrangler.toml for the plain ones; the secrets are ZOOM_ACCOUNT_ID,
 * ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET, ZOOM_WEBHOOK_SECRET and BRIDGE_PASSWORD.
 */

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
/** Compare two strings without stopping at the first difference. */
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

class Problem extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

// ---- Firestore, over its REST API ---------------------------------------------------------------------------------

const toValue = (v) => (v === null || v === undefined ? { nullValue: null }
  : typeof v === 'string' ? { stringValue: v }
    : typeof v === 'boolean' ? { booleanValue: v }
      : Number.isInteger(v) ? { integerValue: String(v) }
        : typeof v === 'number' ? { doubleValue: v }
          : v instanceof Date ? { timestampValue: v.toISOString() }
            : Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
              : { mapValue: { fields: toFields(v) } });
const toFields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toValue(v)]));
const fromValue = (v) => ('stringValue' in v ? v.stringValue
  : 'integerValue' in v ? Number(v.integerValue)
    : 'booleanValue' in v ? v.booleanValue
      : 'doubleValue' in v ? v.doubleValue
        : 'timestampValue' in v ? v.timestampValue
          : 'arrayValue' in v ? (v.arrayValue.values || []).map(fromValue)
            : 'mapValue' in v ? fromFields(v.mapValue.fields || {})
              : null);
const fromFields = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, fromValue(v)]));

const docsUrl = (env) => `${env.FIRESTORE_API || 'https://firestore.googleapis.com/v1'}/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents`;
const docName = (env, path) => `projects/${env.FIREBASE_PROJECT}/databases/(default)/documents/${path}`;

/** The sign-in tokens we hold, per isolate: they last an hour and are renewed a few minutes early. */
const held = new Map();
async function cached(key, make) {
  const have = held.get(key);
  if (have && have.until > Date.now()) return have.token;
  const fresh = await make();
  held.set(key, fresh);
  return fresh.token;
}

/** Sign in as the bridge account. */
function bridgeToken(env) {
  return cached(`bridge:${env.FIREBASE_PROJECT}:${env.IDENTITY_API || ''}`, async () => {
    const res = await fetch(`${env.IDENTITY_API || 'https://identitytoolkit.googleapis.com/v1'}/accounts:signInWithPassword?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${String(env.SITE_ORIGINS || '').split(',')[0].trim()}/` },
      body: JSON.stringify({ email: env.BRIDGE_EMAIL, password: env.BRIDGE_PASSWORD, returnSecureToken: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.idToken) throw new Problem(502, 'bridge-sign-in', `The bridge account could not sign in (${res.status} ${data?.error?.message || ''})`);
    return { token: data.idToken, until: Date.now() + (Number(data.expiresIn || 3600) - 300) * 1000 };
  });
}

async function store(env, method, url, body, token) {
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token || await bridgeToken(env)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}
const storeFailed = (what, r) => new Problem(502, 'store', `${what} failed (${r.status} ${r.data?.error?.status || r.data?.[0]?.error?.status || ''})`);

/** Read one document as the bridge (or as `token`); null when it does not exist. */
async function getDoc(env, path, token) {
  const r = await store(env, 'GET', `${docsUrl(env)}/${path}`, null, token);
  if (r.status === 404) return null;
  if (!r.ok) { const p = storeFailed(`Reading ${path.split('/')[0]}`, r); p.storeStatus = r.status; throw p; }
  return fromFields(r.data.fields);
}
/** Set the given fields of one document, leaving its other fields alone. */
async function setDoc(env, path, data) {
  const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const r = await store(env, 'PATCH', `${docsUrl(env)}/${path}?${mask}`, { fields: toFields(data) });
  if (!r.ok) throw storeFailed(`Writing ${path.split('/')[0]}`, r);
}
async function deleteDoc(env, path) {
  const r = await store(env, 'DELETE', `${docsUrl(env)}/${path}`);
  if (!r.ok && r.status !== 404) throw storeFailed(`Deleting ${path.split('/')[0]}`, r);
}
const equals = (field, value) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: toValue(value) } });
const where = (collection, filters) => ({ from: [{ collectionId: collection }], where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } } });
/** The documents of a collection whose fields equal the given values: [{ id, ...fields }]. */
async function find(env, collection, match) {
  const r = await store(env, 'POST', `${docsUrl(env)}:runQuery`, { structuredQuery: where(collection, Object.entries(match).map(([k, v]) => equals(k, v))) });
  if (!r.ok || !Array.isArray(r.data)) throw storeFailed(`Searching ${collection}`, r);
  return r.data.filter((x) => x.document).map((x) => ({ id: x.document.name.split('/').pop(), ...fromFields(x.document.fields) }));
}
/** How many documents match, without reading them. */
async function count(env, collection, match) {
  const r = await store(env, 'POST', `${docsUrl(env)}:runAggregationQuery`, { structuredAggregationQuery: { structuredQuery: where(collection, Object.entries(match).map(([k, v]) => equals(k, v))), aggregations: [{ alias: 'n', count: {} }] } });
  if (!r.ok || !Array.isArray(r.data)) throw storeFailed(`Counting ${collection}`, r);
  return Number(r.data[0]?.result?.aggregateFields?.n?.integerValue || 0);
}

// ---- Zoom ---------------------------------------------------------------------------------------------------------

function zoomToken(env) {
  return cached(`zoom:${env.ZOOM_CLIENT_ID}:${env.ZOOM_OAUTH || ''}`, async () => {
    const res = await fetch(`${env.ZOOM_OAUTH || 'https://zoom.us/oauth/token'}?grant_type=account_credentials&account_id=${encodeURIComponent(env.ZOOM_ACCOUNT_ID)}`, { method: 'POST', headers: { Authorization: `Basic ${btoa(`${env.ZOOM_CLIENT_ID}:${env.ZOOM_CLIENT_SECRET}`)}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) throw new Problem(502, 'zoom-sign-in', `Zoom refused the keys (${res.status})`);
    return { token: data.access_token, until: Date.now() + (Number(data.expires_in || 3600) - 300) * 1000 };
  });
}
async function zoom(env, method, path, body) {
  const res = await fetch(`${env.ZOOM_API || 'https://api.zoom.us/v2'}${path}`, { method, headers: { Authorization: `Bearer ${await zoomToken(env)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data: data || {} };
}

/** How the room is set up in Zoom: a daily meeting (the only kind that takes personal links and can be renewed). */
function roomSettings(env, from = new Date()) {
  const start = new Date(from.getTime() + 864e5); start.setUTCHours(0, 0, 0, 0);
  return {
    topic: env.ROOM_TOPIC || 'GAIN Prayer Room', type: 8, start_time: `${start.toISOString().slice(0, 19)}Z`, duration: 60, timezone: 'UTC',
    recurrence: { type: 1, repeat_interval: 1, end_times: 60 },
    settings: {
      approval_type: 1, registration_type: 1, // nobody gets in until we approve them: a stranger who finds Zoom's sign-up page stays waiting for ever
      registrants_confirmation_email: false, registrants_email_notification: false, email_notification: false, // members get their link from the members' page, never by email
      join_before_host: true, jbh_time: 0, waiting_room: false, meeting_authentication: false, // the room opens for whoever arrives first
      mute_upon_entry: true, host_video: false, participant_video: false, auto_recording: 'none', audio: 'both',
    },
  };
}

// ---- who is asking ------------------------------------------------------------------------------------------------

/** The member behind a request: their account id and profile, read from Firestore with their own sign-in token. */
async function member(env, request) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let uid = '';
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4)));
    uid = String(claims.user_id || claims.sub || '');
  } catch { /* not a token */ }
  if (!/^[A-Za-z0-9]{6,128}$/.test(uid)) throw new Problem(401, 'signed-out', 'Please sign in again.');
  let profile;
  try { profile = await getDoc(env, `members/${uid}`, token); } catch (e) {
    if ([400, 401, 403].includes(e.storeStatus)) throw new Problem(401, 'signed-out', 'Please sign in again.'); // Firestore did not accept the token
    throw e;
  }
  if (!profile || !profile.email || !profile.name) throw new Problem(403, 'no-profile', 'Please fill in your profile first.');
  return { uid, profile };
}

// ---- the room -----------------------------------------------------------------------------------------------------

const getRoom = (env) => getDoc(env, 'bridge/room');

/**
 * The address of the Zoom login that hosts the room. Zoom gives the host no personal link, and it counts every ask
 * against its limit of three registrations a day for one address, after which it answers "too many requests"
 * instead of "host cannot register". So the host is recognised here, without asking Zoom to register them.
 */
const hostOf = (env) => cached(`host:${env.ZOOM_CLIENT_ID}:${env.ZOOM_HOST || 'me'}`, async () => {
  const r = await zoom(env, 'GET', `/users/${encodeURIComponent(env.ZOOM_HOST || 'me')}`);
  return { token: { email: String(r.data?.email || '').trim().toLowerCase(), id: String(r.data?.id || '') }, until: Date.now() + (r.ok && r.data?.email ? 6 * 3600e3 : 60e3) };
});
/** Remember which member account belongs to the host, so their time in the room is recorded under it (see record()). */
async function isHost(env, room, uid, profile) {
  const name = String(profile.name || '').trim().replace(/\s+/g, ' ');
  if (room.hostUid !== uid || room.hostName !== name) await setDoc(env, 'bridge/room', { hostUid: uid, hostName: name }).catch(() => {});
  return { host: true };
}

/** How long a member's link works after they press Join, in minutes. */
const linkMinutes = (env) => Math.min(60, Math.max(1, Number(env.LINK_MINUTES) || 5));
const setStatus = (env, meetingId, action, registrantId) => zoom(env, 'PUT', `/meetings/${meetingId}/registrants/status`, { action, registrants: [{ id: registrantId }] });

/**
 * Zoom allows TEN changes a day (counted from midnight GMT) to one registration's status, and answers "too many
 * requests" after that. A visit costs two (on, then off), so the bridge keeps count for each member and never
 * spends the last ones on switching a link off: once SPARE or fewer would be left, the link is left on until
 * midnight instead. A member can then always get in; what gives way, for someone who comes and goes more than
 * four times in a day, is that their link stays open for the rest of that day.
 */
const DAILY_CHANGES = 10;
const SPARE = 2; // changes never spent on switching off: one to switch on again, one in hand
const dayOf = (d) => d.toISOString().slice(0, 10);
const usedToday = (link, now) => (link?.changeDay === dayOf(now) ? Number(link.changes || 0) : 0);
const midnight = (now) => { const d = new Date(now); d.setUTCHours(24, 5, 0, 0); return d; }; // five past, so Zoom's own clock has surely turned

/** Ask Zoom to switch a link on or off, and count it. Resolves to Zoom's answer; `limited` when Zoom says "no more today". */
async function change(env, meetingId, uid, link, action, now, also = {}) {
  const r = await setStatus(env, meetingId, action, link.registrantId);
  const limited = r.status === 429;
  link.changes = limited ? DAILY_CHANGES : usedToday(link, now) + 1; link.changeDay = dayOf(now);
  await setDoc(env, `roomLinks/${uid}`, { changeDay: link.changeDay, changes: link.changes, ...(r.ok ? also : {}) });
  return { ...r, limited };
}

/** Switch a member's link off, if today's count allows it; otherwise leave it on until midnight. True when it went off. */
async function switchOff(env, meetingId, uid, link, now = new Date()) {
  const keepOn = () => setDoc(env, `roomLinks/${uid}`, { active: true, activeUntil: midnight(now) }).then(() => false);
  if (usedToday(link, now) >= DAILY_CHANGES - SPARE) return keepOn();
  const r = await change(env, meetingId, uid, link, 'deny', now, { active: false });
  if (r.ok) return true;
  if (r.limited) return keepOn();
  throw new Problem(502, 'zoom', `Zoom would not switch a link off (${r.status}${r.data?.code ? ` code ${r.data.code}` : ''})`);
}

/**
 * A member's link is theirs alone, and it is normally switched off. Pressing Join switches it on for a few minutes;
 * it goes off again as soon as they are in the room (or when the minutes pass), so a link that was passed on or
 * saved does not open the door. Zoom allows only three registrations a day for one address, so a member is
 * registered once and the same registration is switched on and off after that.
 */
async function join(env, request, now = new Date()) {
  const { uid, profile } = await member(env, request);
  const room = await getRoom(env);
  if (!room?.meetingId) throw new Problem(503, 'no-room', 'The Prayer Room is not open yet. Please try again later.');
  const meetingId = String(room.meetingId);
  const have = await getDoc(env, `roomLinks/${uid}`);
  let link = have?.registrantId && String(have.meetingId) === meetingId ? have : null;
  if (!link) {
    const host = await hostOf(env);
    if (host.email && String(profile.email || '').trim().toLowerCase() === host.email) return isHost(env, room, uid, profile); // they start the room from Zoom itself
    const name = String(profile.name).trim().replace(/\s+/g, ' ');
    const cut = name.lastIndexOf(' ');
    // A first name and a last name are both required, here and by Zoom. Turned back before Zoom is asked, because
    // Zoom counts even a refused ask against its three a day for one address.
    if (!profile.email || cut <= 0 || !/\p{L}/u.test(name.slice(0, cut)) || !/\p{L}/u.test(name.slice(cut + 1))) throw new Problem(400, 'no-last-name', 'Please add your first name and last name to your profile (Edit my profile), then press Join again.');
    const r = await zoom(env, 'POST', `/meetings/${meetingId}/registrants`, { email: profile.email, first_name: name.slice(0, cut), last_name: name.slice(cut + 1) });
    if (r.data?.code === 3027) return isHost(env, room, uid, profile); // Zoom gives the room's own host no personal link: they start the room from Zoom itself
    if (r.status === 429) throw new Problem(429, 'zoom-limit', 'Zoom has reached its limit for new joining links for you today. Please try again tomorrow.');
    if (!r.ok || !r.data.registrant_id) throw new Problem(502, 'zoom', `Zoom would not register this member (${r.status}${r.data?.code ? ` code ${r.data.code}` : ''}${(r.data?.errors || []).map((e) => `; field ${String(e.field).slice(0, 30)}`).join('')})`);
    link = { meetingId, registrantId: r.data.registrant_id, joinUrl: r.data.join_url || '', name, active: false, createdAt: new Date() };
    await setDoc(env, `registrants/${link.registrantId}`, { uid, name, meetingId });
    await setDoc(env, `roomLinks/${uid}`, link); // kept at once, so the same member is never registered twice
  }
  const minutes = linkMinutes(env);
  // Already on (they pressed Join a moment ago, or it is staying on until midnight): nothing to ask Zoom.
  if (link.active && link.joinUrl && link.activeUntil && new Date(link.activeUntil) > now) return { url: link.joinUrl, minutes };

  const listed = async () => (await zoom(env, 'GET', `/meetings/${meetingId}/registrants?status=approved&page_size=300`)).data.registrants?.find((x) => x.id === link.registrantId);
  const on = await change(env, meetingId, uid, link, 'approve', now);
  let url = link.joinUrl;
  if (on.limited) { // Zoom will take no more changes today: the link works only if it happens to be on already
    const row = await listed();
    if (!row) throw new Problem(429, 'zoom-limit', 'Zoom has reached its daily limit for your joining link. Please try again tomorrow.');
    url = url || row.join_url || '';
  } else if (!on.ok) throw new Problem(502, 'zoom', `Zoom would not switch the link on (${on.status}${on.data?.code ? ` code ${on.data.code}` : ''})`);
  if (!url) url = (await listed())?.join_url || ''; // Zoom gives the link only once the registration is approved
  if (!url) throw new Problem(502, 'zoom', 'Zoom did not give the link');
  // On for a few minutes if it can be switched off afterwards; otherwise on until midnight, when the count starts again.
  const few = usedToday(link, now) < DAILY_CHANGES - SPARE;
  await setDoc(env, `roomLinks/${uid}`, { joinUrl: url, active: true, activeUntil: few ? new Date(now.getTime() + minutes * 60e3) : midnight(now) });
  return { url, minutes };
}

/** Switch off every link whose time has passed. Run often; it reads only the links that are on. */
export async function expireLinks(env, now = new Date()) {
  const room = await getRoom(env);
  if (!room?.meetingId) return 0;
  let off = 0; let asked = 0;
  for (const link of await find(env, 'roomLinks', { active: true })) {
    if (asked >= 12) break; // the rest wait two minutes: each run stays well inside Cloudflare's free limit on outside requests
    if (link.activeUntil && new Date(link.activeUntil) > now) continue;
    if (String(link.meetingId) !== String(room.meetingId) || !link.registrantId) { await setDoc(env, `roomLinks/${link.id}`, { active: false }); continue; }
    if (env.LINK_OFF === 'on-leave' && (await count(env, 'attendance', { uid: link.id, open: true })) > 0) continue; // still in the room
    asked++;
    if (await switchOff(env, room.meetingId, link.id, link, now).catch((e) => { console.error(`switching a link off failed: ${e?.message || e}`); return false; })) off++;
  }
  return off;
}

/** Remove what the room holds about a member who is deleting their account. */
async function forget(env, request) {
  const { uid } = await member(env, request);
  const link = await getDoc(env, `roomLinks/${uid}`);
  let zoomCleared = true;
  if (link?.registrantId) {
    const r = await zoom(env, 'DELETE', `/meetings/${link.meetingId}/registrants/${encodeURIComponent(link.registrantId)}`);
    zoomCleared = r.ok || r.status === 404 || r.data?.code === 3001;
    await deleteDoc(env, `registrants/${link.registrantId}`);
  }
  await deleteDoc(env, `roomLinks/${uid}`);
  const mine = await find(env, 'attendance', { uid });
  for (const a of mine) await deleteDoc(env, `attendance/${a.id}`);
  return { ok: true, zoom: zoomCleared, attendance: mine.length };
}

// ---- what Zoom tells us -------------------------------------------------------------------------------------------

const phoneLike = (s) => /^\+?[\d\s*()-]{6,}$/.test(String(s || ''));
const when = (s) => { const d = new Date(s || Date.now()); return Number.isNaN(d.getTime()) ? new Date() : d; };

/** Keep the members' "open now, N praying" line in step with the attendance records. */
async function restate(env, room, extra = {}) {
  const n = await count(env, 'attendance', { meetingId: String(room.meetingId), open: true });
  await setDoc(env, 'room/state', { count: n, open: n > 0, updatedAt: new Date(), ...extra });
  return n;
}

async function webhook(env, request) {
  const raw = await request.text();
  const ts = request.headers.get('x-zm-request-timestamp') || '';
  const sig = request.headers.get('x-zm-signature') || '';
  if (!env.ZOOM_WEBHOOK_SECRET) throw new Problem(503, 'not-set-up', 'The webhook secret is not set.');
  if (!same(sig, `v0=${await hmac(env.ZOOM_WEBHOOK_SECRET, `v0:${ts}:${raw}`)}`)) throw new Problem(401, 'bad-signature', 'Not from Zoom.');
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) throw new Problem(401, 'stale', 'Too old.');
  let body;
  try { body = JSON.parse(raw); } catch { throw new Problem(400, 'bad-body', 'Not JSON.'); }

  if (body.event === 'endpoint.url_validation') {
    const plainToken = String(body.payload?.plainToken || '');
    return { plainToken, encryptedToken: await hmac(env.ZOOM_WEBHOOK_SECRET, plainToken) };
  }
  const o = body.payload?.object || {};
  const room = await getRoom(env);
  if (!room?.meetingId || String(o.id) !== String(room.meetingId)) return { ok: true, ignored: 'another meeting' }; // only the Prayer Room is recorded
  // Keep a note of when each kind of message last arrived and whether it was handled: no names, only for fault-finding.
  const kind = String(body.event || 'unknown').replace(/[^a-z_]/gi, '_').slice(0, 40);
  try {
    const done = await record(env, body, o, room);
    await setDoc(env, 'bridge/seen', { [kind]: new Date(), [`${kind}_result`]: 'ok' }).catch(() => {});
    return done;
  } catch (e) {
    await setDoc(env, 'bridge/seen', { [kind]: new Date(), [`${kind}_result`]: `failed: ${String(e?.message || e).slice(0, 200)}` }).catch(() => {});
    throw e;
  }
}

/** Record one message about the Prayer Room. */
async function record(env, body, o, room) {
  const meetingId = String(room.meetingId);

  if (body.event === 'meeting.started') {
    await setDoc(env, 'room/state', { open: true, startedAt: when(o.start_time), updatedAt: new Date() });
  } else if (body.event === 'meeting.ended') {
    const open = await find(env, 'attendance', { meetingId, open: true });
    const end = when(o.end_time);
    for (const a of open) await setDoc(env, `attendance/${a.id}`, { open: false, leaveAt: end, seconds: Math.max(0, Math.round((end - when(a.joinAt)) / 1000)) });
    await setDoc(env, 'room/state', { open: false, count: 0, endedAt: end, updatedAt: new Date() });
  } else if (body.event === 'meeting.participant_joined' || body.event === 'meeting.participant_left') {
    const p = o.participant || {};
    const id = (await sha(`${o.uuid}|${p.user_id}`)).slice(0, 40); // one record per stay: the same person coming back gets a new one
    const before = await getDoc(env, `attendance/${id}`);
    if (body.event === 'meeting.participant_joined') {
      let known = p.registrant_id ? await getDoc(env, `registrants/${p.registrant_id}`) : null;
      // A device signed in to Zoom as the room's host always comes in as the host, whatever link was used. That is
      // not a guest: it is recorded under the host's own member account (known once they have pressed Join there).
      if (!known && room.hostUid && (p.email || p.id)) {
        const host = await hostOf(env).catch(() => null);
        if (host && ((p.email && String(p.email).trim().toLowerCase() === host.email) || (p.id && String(p.id) === host.id))) known = { uid: room.hostUid, name: room.hostName || 'Room host' };
      }
      const joinAt = when(p.join_time || p.date_time);
      const left = before?.leaveAt ? when(before.leaveAt) : null; // the "left" message can arrive first
      await setDoc(env, `attendance/${id}`, {
        uid: known?.uid || null, guest: !known, name: known?.name || (phoneLike(p.user_name) ? 'Phone caller' : String(p.user_name || 'Guest').slice(0, 80)),
        meetingId, meetingUuid: String(o.uuid || ''), joinAt, day: joinAt.toISOString().slice(0, 10), open: !left,
        ...(left ? { seconds: Math.max(0, Math.round((left - joinAt) / 1000)) } : {}),
      });
      if (known && p.registrant_id && env.LINK_OFF !== 'on-leave') { // they are in: the link has done its work (the two-minute check retries if this fails)
        const link = await getDoc(env, `roomLinks/${known.uid}`).catch(() => null);
        if (link?.active && link.registrantId === p.registrant_id) await switchOff(env, meetingId, known.uid, link).catch(() => {});
      }
    } else {
      const leaveAt = when(p.leave_time || p.date_time);
      await setDoc(env, `attendance/${id}`, { meetingId, open: false, leaveAt, ...(before?.joinAt ? { seconds: Math.max(0, Math.round((leaveAt - when(before.joinAt)) / 1000)) } : {}) });
      if (env.LINK_OFF === 'on-leave' && before?.uid) {
        const link = await getDoc(env, `roomLinks/${before.uid}`);
        if (link?.active && link.registrantId && !(link.activeUntil && new Date(link.activeUntil) > new Date())) await switchOff(env, meetingId, before.uid, link).catch(() => {});
      }
    }
    await restate(env, room);
  }
  return { ok: true };
}

// ---- upkeep -------------------------------------------------------------------------------------------------------

async function createRoom(env) {
  const made = await zoom(env, 'POST', `/users/${encodeURIComponent(env.ZOOM_HOST || 'me')}/meetings`, roomSettings(env));
  if (!made.ok || !made.data.id) throw new Problem(502, 'zoom', `Zoom would not create the room (${made.status}${made.data?.code ? ` code ${made.data.code}` : ''})`);
  try {
    await setDoc(env, 'bridge/room', { meetingId: String(made.data.id), createdAt: new Date(), renewedAt: new Date() });
  } catch (e) {
    await zoom(env, 'DELETE', `/meetings/${made.data.id}?schedule_for_reminder=false`); // never leave a room behind that we do not know about
    throw e;
  }
  return String(made.data.id);
}

/** Run every few minutes: make sure the room exists and has dates ahead of it, and correct the "open now" line. */
export async function upkeep(env, now = new Date()) {
  const did = [];
  let room = await getRoom(env);
  if (!room?.meetingId) {
    if (env.ROOM_AUTOCREATE !== 'true') return ['no room yet, and creating one is switched off'];
    room = { meetingId: await createRoom(env) };
    did.push('created the room');
  }
  const m = await zoom(env, 'GET', `/meetings/${room.meetingId}`);
  if (m.status === 404 || m.data?.code === 3001) {
    if (env.ROOM_AUTOCREATE !== 'true') return [...did, 'the room is gone from Zoom, and creating one is switched off'];
    room = { meetingId: await createRoom(env) }; // members' old links stop matching, so each gets a new one the next time they join
    return [...did, 'the room was gone from Zoom: created a new one'];
  }
  if (!m.ok) throw new Problem(502, 'zoom', `Zoom would not show the room (${m.status})`);
  if (m.data.settings && m.data.settings.approval_type !== 1) {
    const r = await zoom(env, 'PATCH', `/meetings/${room.meetingId}`, { settings: { approval_type: 1 } });
    did.push(r.ok ? 'set the room so that nobody gets in until approved' : `Zoom would NOT set the room to "nobody in until approved" (${r.status}${r.data?.code ? ` code ${r.data.code}` : ''})`); // not fatal: the rest of upkeep still matters
  }
  // Anyone Zoom lists as approved must be a member whose minutes are running. Everyone else is switched off:
  // links whose time has passed, and anybody who registered themselves on Zoom's own page.
  const approved = await zoom(env, 'GET', `/meetings/${room.meetingId}/registrants?status=approved&page_size=300`);
  if (!approved.ok) did.push(`Zoom would NOT list the room's registrations (${approved.status}${approved.data?.code ? ` code ${approved.data.code}` : ''})`);
  let off = 0;
  // Set aside everyone whose minutes are running before taking a few: on a busy day they could fill the first
  // places on Zoom's list, and somebody further down who should not be there would never be looked at.
  const running = new Set((await find(env, 'roomLinks', { active: true })).filter((l) => l.activeUntil && new Date(l.activeUntil) > now).map((l) => l.registrantId));
  for (const r of (approved.data?.registrants || []).filter((x) => !running.has(x.id)).slice(0, 8)) { // a few each run, for the same limit
    const known = await getDoc(env, `registrants/${r.id}`);
    const link = known?.uid ? await getDoc(env, `roomLinks/${known.uid}`) : null;
    if (link?.active && link.activeUntil && new Date(link.activeUntil) > now) continue;
    if (link && env.LINK_OFF === 'on-leave' && (await count(env, 'attendance', { uid: known.uid, open: true })) > 0) continue;
    if (link?.registrantId === r.id) { if (await switchOff(env, room.meetingId, known.uid, link, now).catch(() => false)) off++; continue; } // a member's link: counted, and left on if today's changes are nearly spent
    if ((await setStatus(env, room.meetingId, 'deny', r.id)).ok) off++; // nobody we know
  }
  // The other way round: a link we believe is on that Zoom does not list as approved is not on.
  if (approved.ok && (approved.data.registrants || []).length < 300) {
    const on = new Set((approved.data.registrants || []).map((r) => r.id));
    for (const link of (await find(env, 'roomLinks', { active: true })).slice(0, 8)) if (String(link.meetingId) === String(room.meetingId) && !on.has(link.registrantId)) await setDoc(env, `roomLinks/${link.id}`, { active: false });
  }
  if (off) did.push(`switched off ${off} link(s) that should not have been on`);
  const ahead = (m.data.occurrences || []).filter((x) => x.status !== 'deleted' && new Date(x.start_time) > now).length;
  if (ahead < 30) {
    const s = roomSettings(env, now);
    const r = await zoom(env, 'PATCH', `/meetings/${room.meetingId}`, { start_time: s.start_time, duration: s.duration, timezone: s.timezone, recurrence: s.recurrence });
    if (!r.ok) throw new Problem(502, 'zoom', `Zoom would not renew the room's dates (${r.status})`);
    await setDoc(env, 'bridge/room', { renewedAt: now });
    did.push(`renewed the dates (${ahead} were left)`);
  }
  if (m.data.status !== 'started') {
    // Nobody is in the room, so any record still marked "in the room" lost its "left" message.
    const open = await find(env, 'attendance', { meetingId: String(room.meetingId), open: true });
    for (const a of open) await setDoc(env, `attendance/${a.id}`, { open: false, leaveAt: now, lost: true });
    if (open.length) did.push(`closed ${open.length} record(s) left open`);
    const state = await getDoc(env, 'room/state');
    if (!state || state.open || state.count) { await setDoc(env, 'room/state', { open: false, count: 0, updatedAt: now }); did.push('marked the room closed'); }
  } else {
    await restate(env, room, { open: true });
  }
  return did.length ? did : ['nothing to do'];
}

// ---- the door -----------------------------------------------------------------------------------------------------

function cors(env, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.SITE_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return {};
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '86400' };
}
const reply = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = cors(env, request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      if (request.method === 'GET' && url.pathname === '/') return reply({ ok: true, service: 'GAIN Prayer Room bridge' }, 200, headers);
      if (request.method === 'POST' && url.pathname === '/join') return reply(await join(env, request), 200, headers);
      if (request.method === 'POST' && url.pathname === '/forget') return reply(await forget(env, request), 200, headers);
      if (request.method === 'POST' && url.pathname === '/zoom/webhook') return reply(await webhook(env, request), 200, {});
      return reply({ error: 'not-found' }, 404, headers);
    } catch (e) {
      // Keep a note of the last failure of each kind, so it can be looked up without anyone's details: our own
      // messages carry only status codes, and anything else is stripped of addresses, links and long ids.
      if (!(e instanceof Problem) || e.status >= 500) {
        const kind = url.pathname.replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'root';
        const note = String(e instanceof Problem ? `${e.code}: ${e.message}` : e?.message || e).replace(/[\w.+-]+@[\w.-]+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]').replace(/\b[\w-]{20,}\b/g, '[id]').slice(0, 200);
        await setDoc(env, 'bridge/seen', { [`${kind}_error`]: note, [`${kind}_error_at`]: new Date() }).catch(() => {});
      }
      if (e instanceof Problem) {
        if (e.status >= 500) console.error(`${url.pathname}: ${e.code}: ${e.message}`);
        return reply({ error: e.code, message: e.status < 500 || e.code === 'no-room' ? e.message : 'Something went wrong on our side. Please try again in a minute.' }, e.status, headers);
      }
      console.error(`${url.pathname}: ${e?.message || e}`);
      return reply({ error: 'failed', message: 'Something went wrong on our side. Please try again in a minute.' }, 500, headers);
    }
  },
  async scheduled(event, env, ctx) {
    // Every two minutes: switch off links whose minutes have passed. Every ten: the full upkeep as well.
    if (event.cron === '*/2 * * * *') ctx.waitUntil(expireLinks(env).then((n) => { if (n) console.log(`switched off ${n} link(s)`); }, (e) => console.error(`expiring links failed: ${e?.code || ''} ${e?.message || e}`)));
    else ctx.waitUntil(upkeep(env).then((did) => console.log(`upkeep: ${did.join('; ')}`), (e) => console.error(`upkeep failed: ${e?.code || ''} ${e?.message || e}`)));
  },
};

/** For the tests: forget the sign-in tokens held in memory. */
export const forgetTokens = () => held.clear();
