#!/usr/bin/env node
/**
 * The Prayer Room bridge (bridge/worker.js) against the Firebase emulators and a stand-in for Zoom.
 * Run with the emulators up (npm run test:bridge does that): no real account is touched.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMembersPage, renderPrivacyPage } from '../scripts/lib/members.js';
import { createHmac } from 'node:crypto';
import worker, { upkeep, expireLinks, forgetTokens } from '../bridge/worker.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHOTS = process.env.SHOTS || '';

const PROJECT = 'demo-ga';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const STORE = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const IDT = `http://${AUTH}/identitytoolkit.googleapis.com/v1`;
const DOCS = `http://${STORE}/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' };
let passed = 0;
const ok = (what) => { passed++; console.log(`  ✓ ${what}`); };
const post = async (url, body, headers = {}) => { const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: res.status, json: await res.json().catch(() => ({})) }; };

// ---- people -------------------------------------------------------------------------------------------------------
async function verified(email) {
  await post(`${IDT}/accounts:sendOobCode?key=fake`, { requestType: 'EMAIL_SIGNIN', email, continueUrl: 'http://127.0.0.1/members/' });
  const { oobCodes = [] } = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const { oobCode } = oobCodes.filter((c) => c.email === email).pop();
  const { json } = await post(`${IDT}/accounts:signInWithEmailLink?key=fake`, { email, oobCode });
  return { uid: json.localId, token: json.idToken, email };
}
const val = (v) => (v instanceof Date ? { timestampValue: v.toISOString() } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { nullValue: null });
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const as = (who) => (who?.token ? { Authorization: `Bearer ${who.token}` } : who || {});
async function profile(who, name) {
  const w = { update: { name: `projects/${PROJECT}/databases/(default)/documents/members/${who.uid}`, fields: fields({ name, country: 'Ghana', role: 'Member', teams: ['prayer'], email: who.email, agreed: true }) }, updateTransforms: ['createdAt', 'updatedAt'].map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) };
  assert.equal((await post(`${DOCS}:commit`, { writes: [w] }, as(who))).status, 200);
}
const plain = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'booleanValue' in v ? v.booleanValue : 'timestampValue' in v ? v.timestampValue : null]));
const read = async (who, path) => { const res = await fetch(`${DOCS}/${path}`, { headers: as(who) }); return { status: res.status, data: res.ok ? plain((await res.json()).fields) : null }; };
const put = async (who, path, data) => (await fetch(`${DOCS}/${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...as(who) }, body: JSON.stringify({ fields: fields(data) }) })).status;
async function list(who, collection, match) {
  const filters = Object.entries(match || {}).map(([k, v]) => ({ fieldFilter: { field: { fieldPath: k }, op: 'EQUAL', value: val(v) } }));
  const res = await fetch(`${DOCS}:runQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...as(who) }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], ...(filters.length ? { where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } } } : {}) } }) });
  const json = await res.json().catch(() => null);
  return { status: res.status, docs: Array.isArray(json) ? json.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...plain(r.document.fields) })) : [] };
}

// ---- a stand-in for Zoom ------------------------------------------------------------------------------------------
const HOST_EMAIL = 'host@example.org';
const z = { meetings: new Map(), calls: [], next: 81000000001, reg: 0, limited: 0 };
const days = (n, from = Date.now()) => new Date(from + n * 864e5).toISOString();
function zoomServer() {
  const linkOf = (meeting, r) => `http://127.0.0.1:${server.address().port}/w/${meeting.id}?tk=${r.registrant_id}`;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url, 'http://z');
    z.calls.push(`${req.method} ${url.pathname.replace(/\d{6,}/g, ':id').replace(/reg-\d+/g, ':reg')}`);
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
    if (url.pathname === '/oauth/token') return send(200, { access_token: 'zoom-token', expires_in: 3600 });
    if (url.pathname.startsWith('/w/')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><title>Zoom</title><h1 id="zoom">Zoom would open here</h1>'); }
    if (req.headers.authorization !== 'Bearer zoom-token') return send(401, { code: 124, message: 'Invalid access token.' });
    let m;
    if (req.method === 'GET' && url.pathname === '/v2/users/me') return send(z.hideHost ? 404 : 200, z.hideHost ? { code: 1001 } : { id: 'host-1', email: HOST_EMAIL });
    if (req.method === 'POST' && url.pathname === '/v2/users/me/meetings') {
      const id = z.next++;
      z.meetings.set(String(id), { id, status: 'waiting', settings: body.settings, topic: body.topic, type: body.type, occurrences: Array.from({ length: body.recurrence.end_times }, (_, i) => ({ start_time: days(i, new Date(body.start_time).getTime()), status: 'available' })), registrants: new Map() });
      return send(201, { id, settings: body.settings });
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)$/))) {
      const meeting = z.meetings.get(m[1]);
      if (!meeting) return send(404, { code: 3001, message: `Meeting does not exist: ${m[1]}.` });
      if (req.method === 'GET') return send(200, { id: meeting.id, status: meeting.status, occurrences: meeting.occurrences, settings: meeting.settings });
      if (req.method === 'PATCH') {
        if (body.settings) Object.assign(meeting.settings, body.settings);
        if (body.recurrence) meeting.occurrences = Array.from({ length: body.recurrence.end_times }, (_, i) => ({ start_time: days(i, new Date(body.start_time).getTime()), status: 'available' }));
        return send(204);
      }
      if (req.method === 'DELETE') { z.meetings.delete(m[1]); return send(204); }
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)\/registrants$/)) && req.method === 'POST') {
      const meeting = z.meetings.get(m[1]);
      if (!meeting) return send(404, { code: 3001, message: 'Meeting does not exist.' });
      if (z.registerLimit) return send(429, { code: 429, message: 'You have exceeded the daily rate limit of (3) for Add meeting registrant API requests for the registrant.' });
      if (body.email === HOST_EMAIL) return send(400, { code: 3027, message: 'Host can not register' });
      if (!body.first_name) return send(400, { code: 300, message: 'first_name is required' });
      if (!body.last_name) return send(400, { code: 300, message: 'The parameter is required: last_name.' }); // as the real Zoom does
      // As the real Zoom does: with approval needed, a new registration waits and comes back without a link.
      const waits = meeting.settings.approval_type === 1;
      if (!meeting.registrants.has(body.email)) meeting.registrants.set(body.email, { registrant_id: `reg-${++z.reg}`, first_name: body.first_name, last_name: body.last_name || '', status: waits ? 'pending' : 'approved' });
      const r = meeting.registrants.get(body.email);
      return send(201, { id: meeting.id, registrant_id: r.registrant_id, ...(r.status === 'approved' ? { join_url: linkOf(meeting, r) } : {}) });
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)\/registrants$/)) && req.method === 'GET') {
      const meeting = z.meetings.get(m[1]);
      if (!meeting) return send(404, { code: 3001, message: 'Meeting does not exist.' });
      const want = url.searchParams.get('status') || 'approved';
      return send(200, { registrants: [...meeting.registrants].filter(([, r]) => r.status === want).map(([email, r]) => ({ id: r.registrant_id, email, first_name: r.first_name, last_name: r.last_name, status: r.status, ...(r.status === 'approved' ? { join_url: linkOf(meeting, r) } : {}) })) });
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)\/registrants\/status$/)) && req.method === 'PUT') {
      const meeting = z.meetings.get(m[1]);
      if (!meeting) return send(404, { code: 3001, message: 'Meeting does not exist.' });
      if (z.refuseStatus) return send(500, { code: 0, message: 'Something broke.' });
      // As the real Zoom does: ten changes a day to one registration, then "too many requests" until midnight GMT.
      for (const want of body.registrants || []) for (const r of meeting.registrants.values()) if (r.registrant_id === want.id) {
        if ((r.changes || 0) >= 10) { z.limited++; return send(429, { code: 429, message: 'You have exceeded the daily rate limit of (10) for meeting Update registrant\'s status API requests for the registrant.' }); }
        r.changes = (r.changes || 0) + 1; r.status = body.action === 'approve' ? 'approved' : 'denied';
      }
      return send(204);
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)\/registrants\/([^/]+)$/)) && req.method === 'DELETE') {
      const meeting = z.meetings.get(m[1]);
      for (const [email, r] of meeting?.registrants || []) if (r.registrant_id === decodeURIComponent(m[2])) meeting.registrants.delete(email);
      return send(204);
    }
    return send(404, { code: 0, message: 'unknown route' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---- the members' page, in a real browser, talking to the bridge ---------------------------------------------------
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const listen = (handler) => new Promise((resolve) => { const server = http.createServer(handler); server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })); });

async function page() {
  console.log("The members' page");
  const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
  let down = false; // lets the test switch the bridge off
  const bridge = await listen(async (req, res) => {
    if (down) { res.writeHead(503, { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Headers': 'Authorization' }); return res.end('{}'); }
    let raw = ''; for await (const c of req) raw += c;
    const out = await worker.fetch(new Request(`${bridge.url}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : raw }), env);
    res.writeHead(out.status, Object.fromEntries(out.headers)); res.end(await out.text());
  });
  const site = { name: 'Glorious Anchor', network: 'Glorious Anchor International Network (GAIN)', contactEmail: 'info@example.org', membersApproval: false, prayerRoom: { bridge: bridge.url },
    firebase: { apiKey: 'fake-api-key', authDomain: `${PROJECT}.firebaseapp.com`, projectId: PROJECT, appId: '1:1:web:1' } };
  const web = await listen(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/members/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(renderMembersPage(site, { emulator: { auth: AUTH, firestore: STORE } })); }
      if (url.pathname === '/privacy/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(renderPrivacyPage(site)); }
      const file = path.join(ROOT, 'src', path.normalize(url.pathname));
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(await readFile(file));
    } catch { res.writeHead(404); res.end('not found'); }
  });
  env.SITE_ORIGINS = web.url;
  site.url = web.url;
  const b = await chromium.launch();
  const errors = [];
  const shot = async (pg, name) => { if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await pg.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };
  const signIn = async (context, email, name) => {
    const pg = await context.newPage();
    pg.on('pageerror', (e) => errors.push(String(e)));
    pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await pg.goto(`${web.url}/members/`);
    await pg.locator('#mSignedOut').waitFor({ state: 'visible', timeout: 15000 });
    await pg.fill('#mEmail', email); await pg.click('#mEmailForm button');
    await pg.locator('#mLinkSent').waitFor({ state: 'visible', timeout: 15000 }).catch(async (e) => { throw new Error(`no "check your email" panel: status "${await pg.textContent('#mStatus')}"; errors ${JSON.stringify(errors)}; ${e.message.split('\n')[0]}`); });
    const { oobCodes = [] } = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
    await pg.goto(oobCodes.filter((c) => c.email === email).pop().oobLink);
    await Promise.race([pg.locator('#mProfile').waitFor({ state: 'visible', timeout: 15000 }), pg.locator('#mHome').waitFor({ state: 'visible', timeout: 15000 })]);
    if (await pg.locator('#mProfile').isVisible()) {
      await pg.fill('#mFirst', name.slice(0, name.lastIndexOf(' '))); await pg.fill('#mLast', name.slice(name.lastIndexOf(' ') + 1)); await pg.fill('#mCountry', 'Kenya'); await pg.selectOption('#mRole', 'Member'); await pg.check('#mAgree'); await pg.click('#mSave');
      await pg.locator('#mHome').waitFor({ state: 'visible', timeout: 15000 });
    }
    return pg;
  };
  try {
    const meetingId = [...z.meetings.keys()][0];
    const phone = await b.newContext({ viewport: { width: 390, height: 844 } });
    const pg = await signIn(phone, 'wanjiru@example.org', 'Wanjiru Kamau');
    await pg.locator('#mRoomState').filter({ hasText: /Nobody is in the room/ }).waitFor({ timeout: 15000 });
    assert.equal(await pg.locator('#mAttendance').isVisible(), false, 'a member does not see the attendance card');
    assert.equal(await pg.locator('#mMyTime').isVisible(), false);
    assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scrolling on a phone');
    await shot(pg, 'room-1-member-home');
    ok('a member sees the Prayer Room card, with the room shown as empty');

    await pg.click('#mJoin');
    await pg.waitForURL(/\/w\/\d+\?tk=reg-\d+$/, { timeout: 15000 });
    assert.equal(await pg.textContent('#zoom'), 'Zoom would open here');
    const reg = z.meetings.get(meetingId).registrants.get('wanjiru@example.org');
    assert.deepEqual({ first: reg.first_name, last: reg.last_name }, { first: 'Wanjiru', last: 'Kamau' });
    ok('pressing Join the Prayer Room takes the member to their own Zoom link, registered under the name in their profile');

    // Zoom reports her in the room, with one other person; she goes back to the members' page.
    const t = Date.now() - 20 * 60e3;
    await hook('meeting.started', { id: meetingId, uuid: 'b1', start_time: new Date(t).toISOString() });
    await hook('meeting.participant_joined', { id: meetingId, uuid: 'b1', participant: { user_id: '301', user_name: 'Wanjiru Kamau', registrant_id: reg.registrant_id, join_time: new Date(t).toISOString() } });
    await hook('meeting.participant_joined', { id: meetingId, uuid: 'b1', participant: { user_id: '302', user_name: 'A Friend', join_time: new Date(t + 60e3).toISOString() } });
    await pg.goBack();
    await pg.locator('#mHome').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await pg.locator('#mJoin').isDisabled(), false, 'the button works again after coming back from Zoom');
    await pg.reload();
    await pg.locator('#mRoomState').filter({ hasText: 'Open now: 2 people are praying.' }).waitFor({ timeout: 15000 });
    await pg.locator('#mMyTime').filter({ hasText: /Your time in the Prayer Room: (19|20|21) min today, (19|20|21) min in the last seven days\./ }).waitFor({ timeout: 15000 });
    await shot(pg, 'room-2-open');
    ok('the card shows the room open with the number praying, and the member\'s own time');

    // An administrator sees the day's attendance.
    assert.equal(await put(OWNER, 'admins/lead@example.org', { since: 'test' }), 200);
    const desk = await b.newContext({ viewport: { width: 1100, height: 900 } });
    const ad = await signIn(desk, 'lead@example.org', 'Lead Admin');
    await ad.locator('#mAttendance').waitFor({ state: 'visible', timeout: 15000 });
    await ad.locator('#mAttRows tr').first().waitFor({ timeout: 15000 });
    const table = await ad.locator('#mAttRows').innerText();
    assert.match(table, /Wanjiru Kamau/); assert.match(table, /A Friend \(guest\)/); assert.match(table, /In the room now/);
    assert.match(await ad.textContent('#mAttSummary'), /in the room now/);
    await hook('meeting.participant_left', { id: meetingId, uuid: 'b1', participant: { user_id: '301', registrant_id: reg.registrant_id, leave_time: new Date(t + 15 * 60e3).toISOString() } });
    await ad.click('#mAttLoad');
    await ad.locator('#mAttRows tr', { hasText: 'Wanjiru Kamau' }).filter({ hasText: '15 min' }).waitFor({ timeout: 15000 });
    await shot(ad, 'room-3-attendance');
    await ad.fill('#mAttDay', '2020-01-01'); await ad.click('#mAttLoad');
    await ad.locator('#mAttSummary').filter({ hasText: 'Nobody is recorded for this day.' }).waitFor({ timeout: 15000 });
    ok('an administrator sees who came in, when they left and how long they stayed, day by day');

    // The room's host has no personal link; a broken bridge gives a plain message and blocks nothing else.
    const hostPage = await signIn(await b.newContext({ viewport: { width: 1100, height: 900 } }), HOST_EMAIL, 'Room Host');
    await hostPage.click('#mJoin');
    await hostPage.locator('#mJoinNote').filter({ hasText: /You are the host of the Prayer Room/ }).waitFor({ timeout: 15000 });
    down = true;
    await pg.click('#mJoin');
    await pg.locator('#mJoinNote').filter({ hasText: /did not answer|try again/i }).waitFor({ timeout: 15000 });
    assert.equal(await pg.locator('#mJoin').isDisabled(), false);
    pg.once('dialog', (d) => d.accept());
    await pg.click('#mDelete');
    await pg.locator('#mStatus').filter({ hasText: /could not remove your Prayer Room record just now, so nothing has been deleted/ }).waitFor({ timeout: 15000 });
    assert.equal((await list(OWNER, 'members', { email: 'wanjiru@example.org' })).docs.length, 1, 'the profile is still there');
    ok('the host is told to start the room from Zoom; if the bridge is down the member is told plainly and nothing is half-deleted');

    down = false;
    pg.once('dialog', (d) => d.accept());
    await pg.click('#mDelete');
    await pg.locator('#mSignedOut').waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await pg.textContent('#mStatus'), /have been deleted/);
    assert.equal((await list(OWNER, 'members', { email: 'wanjiru@example.org' })).docs.length, 0);
    assert.equal((await list(OWNER, 'attendance')).docs.filter((a) => a.name === 'Wanjiru Kamau').length, 0);
    assert.equal(z.meetings.get(meetingId).registrants.has('wanjiru@example.org'), false);
    ok('deleting the account removes the profile, the attendance record and the Zoom registration');

    // While the room is being tried out, only administrators see its card.
    site.prayerRoom.preview = true;
    await hostPage.reload(); await hostPage.locator('#mHome').waitFor({ state: 'visible', timeout: 15000 });
    await hostPage.locator('#mGroups, #mNoGroups').first().waitFor({ state: 'attached' });
    await ad.reload(); await ad.locator('#mAttendance').waitFor({ state: 'visible', timeout: 15000 });
    await ad.locator('#mRoom').waitFor({ state: 'visible', timeout: 15000 });
    assert.match(await ad.textContent('#mRoom'), /only administrators see this card/);
    await hostPage.waitForTimeout(1500);
    assert.equal(await hostPage.locator('#mRoom').isVisible(), false, 'a member does not see the room while it is being tried out');
    site.prayerRoom.preview = false;
    ok('while the room is being tried out, administrators see it and members do not');

    const priv = await desk.newPage();
    await priv.goto(`${web.url}/privacy/`);
    assert.match(await priv.textContent('#prayer-room'), /If you join the Prayer Room/);
    assert.deepEqual(errors.filter((e) => !/503|Failed to fetch|blocked by CORS policy/.test(e)) /* the bridge was switched off on purpose above */, [], 'no errors in the browser');
    ok('the privacy notice explains the Prayer Room; the pages ran without errors');
  } finally {
    await b.close(); bridge.server.close(); web.server.close();
  }
}

// ---- the tests ----------------------------------------------------------------------------------------------------
async function reset() {
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`http://${STORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  forgetTokens();
}

await reset();
const rulesText = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const BRIDGE_UID = rulesText.match(/function bridge\(\) \{\s*return request\.auth != null && request\.auth\.uid == '([^']+)'/)[1];
const zs = await zoomServer();
const zoomAt = `http://127.0.0.1:${zs.address().port}`;
const env = {
  FIREBASE_PROJECT: PROJECT, FIREBASE_API_KEY: 'fake', FIRESTORE_API: `http://${STORE}/v1`, IDENTITY_API: IDT, SITE_ORIGINS: 'https://site.example,https://www.site.example',
  BRIDGE_EMAIL: 'prayer-room-bridge@example.org', BRIDGE_PASSWORD: 'a-long-test-password', ZOOM_API: `${zoomAt}/v2`, ZOOM_OAUTH: `${zoomAt}/oauth/token`,
  ZOOM_ACCOUNT_ID: 'acct', ZOOM_CLIENT_ID: 'client', ZOOM_CLIENT_SECRET: 'secret', ZOOM_WEBHOOK_SECRET: 'hook-secret', ROOM_AUTOCREATE: 'false',
};
// The bridge account, with the account id the rules name (the emulator lets the project owner choose it).
assert.equal((await post(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, { localId: BRIDGE_UID, email: env.BRIDGE_EMAIL, password: env.BRIDGE_PASSWORD }, OWNER)).status, 200);

const call = async (path, { who, method = 'POST', origin, body, headers = {} } = {}) => {
  const res = await worker.fetch(new Request(`https://bridge.example${path}`, { method, headers: { ...(who ? { Authorization: `Bearer ${who.token}` } : {}), ...(origin ? { Origin: origin } : {}), ...headers }, body }), env);
  return { status: res.status, json: await res.json().catch(() => null), headers: res.headers };
};
const hook = async (event, object, { secret = env.ZOOM_WEBHOOK_SECRET, age = 0, payload } = {}) => {
  const raw = JSON.stringify({ event, event_ts: Date.now(), payload: payload || { account_id: 'acct', object } });
  const ts = String(Math.floor(Date.now() / 1000) - age);
  return call('/zoom/webhook', { body: raw, headers: { 'Content-Type': 'application/json', 'x-zm-request-timestamp': ts, 'x-zm-signature': `v0=${createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex')}` } });
};

try {
  console.log('Access rules for the room\'s records');
  const ama = await verified('ama@example.org'); await profile(ama, 'Ama Serwaa Mensah');
  const kofi = await verified('kofi@example.org'); await profile(kofi, 'Kofi Boateng');
  const oneName = await verified('abena@example.org'); await profile(oneName, 'Abena');
  const boss = await verified('boss@example.org'); await profile(boss, 'Boss Admin');
  const host = await verified(HOST_EMAIL); await profile(host, 'Room Host');
  const noProfile = await verified('new@example.org');
  const noLink = await verified('efua@example.org'); await profile(noLink, 'Efua Owusu');
  assert.equal(await put(OWNER, 'admins/boss@example.org', { since: 'test' }), 200);
  for (const [path, data] of [['bridge/room', { meetingId: '1' }], [`roomLinks/${ama.uid}`, { joinUrl: 'https://evil.example' }], ['registrants/reg-x', { uid: ama.uid }], ['attendance/x', { uid: ama.uid, open: true }], ['room/state', { open: true, count: 99 }]]) {
    assert.equal(await put(ama, path, data), 403, `a member must not write ${path}`);
    assert.equal(await put(boss, path, data), 403, `an administrator must not write ${path} either`);
  }
  for (const path of ['bridge/room', `roomLinks/${ama.uid}`, 'registrants/reg-x']) assert.equal((await read(boss, path)).status, 403, `only the bridge reads ${path}`);
  ok('nobody but the bridge can write the room\'s records, and its private ones are closed even to administrators');

  console.log('Upkeep and the room');
  assert.deepEqual(await upkeep(env), ['no room yet, and creating one is switched off']);
  assert.equal(z.meetings.size, 0);
  assert.equal((await call('/join', { who: ama })).status, 503);
  ok('with room creation switched off, upkeep creates nothing and joining says the room is not open yet');
  env.ROOM_AUTOCREATE = 'true';
  assert.ok((await upkeep(env)).includes('created the room'));
  assert.equal(z.meetings.size, 1);
  const first = [...z.meetings.values()][0];
  assert.equal(first.settings.approval_type, 1, 'nobody gets in until we approve them'); assert.equal(first.settings.join_before_host, true); assert.equal(first.settings.waiting_room, false);
  assert.equal(first.settings.registrants_confirmation_email, false); assert.equal(first.occurrences.length, 60);
  assert.deepEqual(await upkeep(env), ['nothing to do']);
  assert.deepEqual(await upkeep(env), ['nothing to do']);
  assert.equal(z.meetings.size, 1, 'upkeep never creates a second room');
  ok('upkeep creates the room once (daily, 60 dates, nobody in until approved, no emails) and then leaves it alone');

  console.log('Joining');
  assert.equal((await call('/join')).status, 401);
  assert.equal((await call('/join', { who: { token: 'not.a.token' } })).status, 401);
  assert.equal((await call('/join', { who: { token: `x.${Buffer.from(JSON.stringify({ user_id: ama.uid })).toString('base64url')}.x` } })).status, 401, 'a made-up token naming a real member is refused');
  assert.equal((await call('/join', { who: noProfile })).json.error, 'no-profile');
  ok('joining needs a real sign-in and a profile');
  const reg = (email) => first.registrants.get(email);
  const link = async (m) => (await read(OWNER, `roomLinks/${m.uid}`)).data;
  const j1 = await call('/join', { who: ama, origin: 'https://site.example' });
  assert.equal(j1.status, 200); assert.match(j1.json.url, /^http:\/\/127\.0\.0\.1:\d+\/w\/\d+\?tk=reg-1$/); assert.equal(j1.json.minutes, 5);
  assert.equal(j1.headers.get('access-control-allow-origin'), 'https://site.example');
  assert.equal((await call('/join', { who: ama, origin: 'https://elsewhere.example' })).headers.get('access-control-allow-origin'), null);
  assert.deepEqual(reg('ama@example.org'), { registrant_id: 'reg-1', first_name: 'Ama Serwaa', last_name: 'Mensah', status: 'approved', changes: 1 });
  const before = z.calls.filter((c) => c === 'POST /v2/meetings/:id/registrants').length;
  assert.equal((await call('/join', { who: ama })).json.url, j1.json.url);
  assert.equal(reg('ama@example.org').changes, 1, 'pressing Join again while the link is on asks Zoom for nothing');
  assert.equal(z.calls.filter((c) => c === 'POST /v2/meetings/:id/registrants').length, before, 'a member is registered with Zoom once only (Zoom allows three a day)');
  const j2 = await call('/join', { who: kofi });
  assert.match(j2.json.url, /tk=reg-2$/); assert.deepEqual(reg('kofi@example.org'), { registrant_id: 'reg-2', first_name: 'Kofi', last_name: 'Boateng', status: 'approved', changes: 1 });
  const asked = z.calls.length;
  const short = await call('/join', { who: oneName });
  assert.equal(short.status, 400); assert.equal(short.json.error, 'no-last-name'); assert.match(short.json.message, /first name and last name/);
  assert.equal(z.calls.length, asked, 'a profile without a last name is turned back before Zoom is asked, so none of Zoom\'s three asks a day is spent');
  const asks = () => z.calls.filter((c) => c === 'POST /v2/meetings/:id/registrants').length;
  const beforeHost = asks();
  for (let i = 0; i < 5; i++) assert.deepEqual((await call('/join', { who: host })).json, { host: true });
  assert.equal(asks(), beforeHost, 'the host is recognised without asking Zoom to register them, however often they press Join');
  z.hideHost = true; forgetTokens();
  assert.deepEqual((await call('/join', { who: host })).json, { host: true }, 'and if Zoom will not say who the host is, its refusal to register them still tells us');
  z.hideHost = false; forgetTokens();
  z.registerLimit = true;
  const limited = await call('/join', { who: noLink });
  assert.equal(limited.status, 429); assert.match(limited.json.message, /try again tomorrow/);
  z.registerLimit = false;
  assert.equal((await read(ama, `roomLinks/${ama.uid}`)).status, 403, 'a member cannot read links from the database, only ask the bridge for their own');
  ok('each member gets their own link when they press Join; the room\'s host is told to start it from Zoom');

  console.log('A link works only for its owner, for a few minutes');
  assert.equal((await link(ama)).active, true);
  assert.equal(await expireLinks(env), 0); assert.equal(reg('ama@example.org').status, 'approved');
  ok('a link stays on while its few minutes are running');
  assert.equal(await expireLinks(env, new Date(Date.now() + 6 * 60e3)), 2);
  assert.equal(reg('ama@example.org').status, 'denied'); assert.equal(reg('kofi@example.org').status, 'denied');
  assert.equal((await link(ama)).active, false);
  ok('when the minutes pass, the link is switched off in Zoom: a saved or forwarded link opens nothing');
  const again = await call('/join', { who: ama });
  assert.equal(again.json.url, j1.json.url); assert.equal(reg('ama@example.org').status, 'approved'); assert.equal(reg('kofi@example.org').status, 'denied');
  ok('pressing Join switches the member\'s own link back on, and nobody else\'s');
  first.registrants.set('stranger@example.net', { registrant_id: 'reg-stranger', first_name: 'A', last_name: 'Stranger', status: 'pending' });
  await upkeep(env);
  assert.equal(reg('stranger@example.net').status, 'pending', 'someone who signs up on Zoom\'s own page is never approved');
  first.registrants.get('stranger@example.net').status = 'approved'; reg('kofi@example.org').status = 'approved'; // as if approved by hand in Zoom, or a switch-off was lost
  assert.ok((await upkeep(env)).some((d) => /switched off 2 link\(s\)/.test(d)));
  assert.equal(reg('stranger@example.net').status, 'denied'); assert.equal(reg('kofi@example.org').status, 'denied'); assert.equal(reg('ama@example.org').status, 'approved');
  first.settings.approval_type = 0;
  assert.ok((await upkeep(env)).some((d) => /nobody gets in until approved/.test(d))); assert.equal(first.settings.approval_type, 1);
  ok('upkeep switches off anyone approved who should not be, and keeps the room on "nobody in until approved"');
  // A busy day: ten members whose links are properly on come first in Zoom's list, and a stranger comes last.
  const busy = Array.from({ length: 10 }, (_, i) => `reg-busy-${i}`);
  const soon = new Date(Date.now() + 5 * 60e3);
  for (const id of busy) {
    first.registrants.set(`${id}@example.org`, { registrant_id: id, first_name: 'Busy', last_name: 'Member', status: 'approved' });
    assert.equal(await put(OWNER, `roomLinks/${id}`, { meetingId: String(first.id), registrantId: id, joinUrl: 'https://zoom.example/x', active: true, activeUntil: soon }), 200);
    assert.equal(await put(OWNER, `registrants/${id}`, { uid: id, name: 'Busy Member', meetingId: String(first.id) }), 200);
  }
  first.registrants.delete('stranger@example.net');
  first.registrants.set('stranger@example.net', { registrant_id: 'reg-stranger', first_name: 'A', last_name: 'Stranger', status: 'approved' });
  assert.ok((await upkeep(env)).some((d) => /switched off 1 link\(s\)/.test(d)));
  assert.equal(reg('stranger@example.net').status, 'denied');
  for (const id of busy) {
    assert.equal(reg(`${id}@example.org`).status, 'approved');
    first.registrants.delete(`${id}@example.org`);
    for (const path of [`roomLinks/${id}`, `registrants/${id}`]) await fetch(`${DOCS}/${path}`, { method: 'DELETE', headers: OWNER });
  }
  ok('on a busy day, with many links properly on, somebody who should not be there is still found');
  z.refuseStatus = true;
  assert.equal((await call('/join', { who: kofi })).status, 502);
  z.refuseStatus = false;
  ok('if Zoom will not switch a link on, the member is told to try again and gets no link');

  console.log('What Zoom reports');
  const room = String(first.id);
  assert.equal((await hook('meeting.started', { id: room, uuid: 'u1' }, { secret: 'wrong' })).status, 401);
  assert.equal((await hook('meeting.started', { id: room, uuid: 'u1' }, { age: 900 })).status, 401);
  const v = await hook('endpoint.url_validation', null, { payload: { plainToken: 'abc123' } });
  assert.deepEqual(v.json, { plainToken: 'abc123', encryptedToken: createHmac('sha256', env.ZOOM_WEBHOOK_SECRET).update('abc123').digest('hex') });
  ok('messages are accepted only with Zoom\'s signature and a fresh time; Zoom\'s address check is answered');
  assert.equal((await hook('meeting.participant_joined', { id: '999', uuid: 'other', participant: { user_id: '1', user_name: 'Someone Else', join_time: days(0) } })).json.ignored, 'another meeting');
  assert.equal((await list(OWNER, 'attendance')).docs.length, 0);
  ok('other meetings on the Zoom account are not recorded');

  const t0 = Date.now() - 3600e3;
  const at = (min) => new Date(t0 + min * 60e3).toISOString();
  await hook('meeting.started', { id: room, uuid: 'u1', start_time: at(0) });
  assert.equal(reg('ama@example.org').status, 'approved', 'Ama pressed Join a moment ago, so her link is on');
  assert.equal((await hook('meeting.participant_joined', { id: room, uuid: 'u1', participant: { user_id: '101', user_name: 'Ama Serwaa Mensah', registrant_id: 'reg-1', join_time: at(0) } })).status, 200);
  assert.equal(reg('ama@example.org').status, 'denied'); assert.equal((await link(ama)).active, false);
  ok('once a member is in the room their link is switched off, so it cannot bring anyone else in');
  await hook('meeting.participant_joined', { id: room, uuid: 'u1', participant: { user_id: '102', user_name: 'A Visitor', join_time: at(1) } });
  await hook('meeting.participant_joined', { id: room, uuid: 'u1', participant: { user_id: '103', user_name: '+44 7700 900123', join_time: at(2) } });
  let state = (await read(kofi, 'room/state')).data;
  assert.equal(state.open, true); assert.equal(state.count, 3);
  let all = (await list(boss, 'attendance')).docs;
  assert.equal(all.length, 3);
  const amaRow = all.find((a) => a.uid === ama.uid);
  assert.equal(amaRow.name, 'Ama Serwaa Mensah'); assert.equal(amaRow.open, true); assert.equal(amaRow.guest, false); assert.equal(amaRow.day, at(0).slice(0, 10));
  assert.deepEqual(all.filter((a) => a.guest).map((a) => a.name).sort(), ['A Visitor', 'Phone caller']);
  ok('a member who joins is recorded under their account; guests by the name they gave; a phone number is never kept');
  await hook('meeting.participant_left', { id: room, uuid: 'u1', participant: { user_id: '101', user_name: 'Ama Serwaa Mensah', registrant_id: 'reg-1', leave_time: at(25) } });
  all = (await list(boss, 'attendance')).docs;
  const left = all.find((a) => a.uid === ama.uid);
  assert.equal(left.open, false); assert.equal(left.seconds, 25 * 60);
  assert.equal((await read(kofi, 'room/state')).data.count, 2);
  // She comes back: a second record. This time the "left" message arrives before the "joined" one.
  await hook('meeting.participant_left', { id: room, uuid: 'u1', participant: { user_id: '104', registrant_id: 'reg-1', leave_time: at(50) } });
  await hook('meeting.participant_joined', { id: room, uuid: 'u1', participant: { user_id: '104', user_name: 'Ama Serwaa Mensah', registrant_id: 'reg-1', join_time: at(40) } });
  const hers = (await list(ama, 'attendance', { uid: ama.uid })).docs;
  assert.deepEqual(hers.map((a) => a.seconds).sort((a, b) => a - b), [600, 1500]);
  assert.ok(hers.every((a) => a.open === false));
  assert.equal((await list(ama, 'attendance')).status, 403, 'a member cannot list everyone\'s attendance');
  assert.equal((await list(ama, 'attendance', { uid: kofi.uid })).status, 403, 'nor another member\'s');
  assert.equal((await read(noProfile, 'room/state')).status, 200);
  ok('leaving records the time in the room; coming back makes a second record, even when Zoom\'s messages arrive out of order; a member reads only their own');
  await hook('meeting.ended', { id: room, uuid: 'u1', end_time: at(60) });
  all = (await list(boss, 'attendance')).docs;
  assert.ok(all.every((a) => a.open === false)); assert.equal(all.find((a) => a.name === 'A Visitor').seconds, 59 * 60);
  state = (await read(kofi, 'room/state')).data;
  assert.equal(state.open, false); assert.equal(state.count, 0);
  ok('when the room closes, everyone still inside is recorded as leaving then');

  await hook('meeting.started', { id: room, uuid: 'uh', start_time: days(0) });
  await hook('meeting.participant_joined', { id: room, uuid: 'uh', participant: { user_id: '301', user_name: 'Some Zoom Display Name', id: 'host-1', email: HOST_EMAIL.toUpperCase(), join_time: days(0) } });
  await hook('meeting.participant_left', { id: room, uuid: 'uh', participant: { user_id: '301', id: 'host-1', leave_time: new Date(Date.now() + 120e3).toISOString() } });
  await hook('meeting.ended', { id: room, uuid: 'uh', end_time: new Date(Date.now() + 121e3).toISOString() });
  const hosted = (await list(OWNER, 'attendance', { uid: host.uid })).docs;
  assert.equal(hosted.length, 1); assert.equal(hosted[0].guest, false); assert.equal(hosted[0].name, 'Room Host'); assert.equal(hosted[0].seconds, 120);
  ok('a device signed in to Zoom as the room\'s host is recorded under the host\'s own member account, not as a guest');

  console.log('Zoom allows ten changes a day to one link');
  const efua = () => reg('efua@example.org');
  const visit = async (n) => {
    assert.equal((await call('/join', { who: noLink })).status, 200); assert.equal(efua().status, 'approved');
    await hook('meeting.participant_joined', { id: room, uuid: 'ul', participant: { user_id: `40${n}`, user_name: 'Efua Owusu', registrant_id: efua().registrant_id, join_time: days(0) } });
    const after = efua().status;
    await hook('meeting.participant_left', { id: room, uuid: 'ul', participant: { user_id: `40${n}`, registrant_id: efua().registrant_id, leave_time: new Date(Date.now() + 60e3).toISOString() } });
    return after;
  };
  await hook('meeting.started', { id: room, uuid: 'ul', start_time: days(0) });
  for (let n = 1; n <= 4; n++) assert.equal(await visit(n), 'denied', `visit ${n}: the link goes off once she is in`);
  assert.equal(efua().changes, 8);
  assert.equal(await visit(5), 'approved', 'on the fifth visit the link is left on, so that Zoom\'s limit is never met');
  for (let n = 6; n <= 9; n++) assert.equal(await visit(n), 'approved');
  assert.equal(efua().changes, 9); assert.equal(z.limited, 0, 'Zoom never had to refuse');
  const until = new Date((await link(noLink)).activeUntil);
  assert.equal(until.getUTCHours(), 0); assert.ok(until > new Date() && until - Date.now() <= 24.2 * 3600e3, 'left on until midnight GMT');
  assert.equal(await expireLinks(env), 0);
  ok('four visits a day switch the link off each time; after that it stays on until midnight, and the member is never shut out');
  for (const r of first.registrants.values()) r.changes = 0; // midnight GMT: Zoom starts counting again
  assert.equal(await expireLinks(env, new Date(until.getTime() + 60e3)), 1); assert.equal(efua().status, 'denied');
  ok('after midnight the link is switched off again and the count starts afresh');
  efua().changes = 10; // as if the count had been used up some other way
  const shut = await call('/join', { who: noLink });
  assert.equal(shut.status, 429); assert.match(shut.json.message, /try again tomorrow/);
  efua().status = 'approved';
  assert.equal((await call('/join', { who: noLink })).status, 200, 'if the link happens to be on, it is still handed out');
  assert.equal(new Date((await link(noLink)).activeUntil).getUTCHours(), 0);
  await hook('meeting.ended', { id: room, uuid: 'ul', end_time: new Date(Date.now() + 120e3).toISOString() });
  ok('if Zoom does refuse, the member is told plainly, and a link that is already on still works');

  console.log('Upkeep, later on');
  await hook('meeting.started', { id: room, uuid: 'u2', start_time: days(0) });
  await hook('meeting.participant_joined', { id: room, uuid: 'u2', participant: { user_id: '201', user_name: 'Kofi', registrant_id: 'reg-2', join_time: days(0) } });
  assert.equal((await read(kofi, 'room/state')).data.count, 1);
  first.status = 'waiting'; // Zoom says the room is empty, but the "left" message never came
  assert.ok((await upkeep(env)).some((d) => /closed 1 record/.test(d)));
  assert.equal((await read(kofi, 'room/state')).data.count, 0);
  first.occurrences = first.occurrences.slice(0, 12).map((o, i) => ({ ...o, start_time: days(i + 1) }));
  assert.ok((await upkeep(env)).some((d) => /renewed the dates \(12 were left\)/.test(d)));
  assert.equal(first.occurrences.length, 60);
  assert.deepEqual(await upkeep(env), ['nothing to do']);
  ok('upkeep closes a record whose "left" message was lost, and renews the room\'s dates before they run out');
  z.meetings.delete(room);
  assert.ok((await upkeep(env)).includes('the room was gone from Zoom: created a new one'));
  assert.equal(z.meetings.size, 1);
  const j3 = await call('/join', { who: ama });
  assert.notEqual(j3.json.url, j1.json.url); assert.match(j3.json.url, new RegExp(`/w/${[...z.meetings.keys()][0]}\\?tk=`));
  ok('if the room disappears from Zoom a new one is made, and members get new links the next time they join');

  console.log('Deleting an account');
  const gone = await call('/forget', { who: ama });
  assert.deepEqual(gone.json, { ok: true, zoom: true, attendance: 2 });
  assert.equal((await list(OWNER, 'attendance', { uid: ama.uid })).docs.length, 0);
  assert.equal((await read(OWNER, `roomLinks/${ama.uid}`)).status, 404);
  assert.equal([...z.meetings.values()][0].registrants.has('ama@example.org'), false);
  assert.ok((await list(OWNER, 'attendance')).docs.length >= 3, 'other people\'s records stay');
  ok('a member who deletes their account is removed from the room\'s records and from Zoom');

  if (process.env.NO_BROWSER !== '1') await page();

  console.log(`\n${passed} checks passed`);
} finally {
  zs.close();
}
