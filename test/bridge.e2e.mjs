#!/usr/bin/env node
/**
 * The Prayer Room bridge (bridge/worker.js) against the Firebase emulators and a stand-in for Zoom.
 * Run with the emulators up (npm run test:bridge does that): no real account is touched.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import worker, { upkeep, forgetTokens } from '../bridge/worker.js';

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
const val = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { nullValue: null });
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
const z = { meetings: new Map(), calls: [], next: 81000000001, reg: 0 };
const days = (n, from = Date.now()) => new Date(from + n * 864e5).toISOString();
function zoomServer() {
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url, 'http://z');
    z.calls.push(`${req.method} ${url.pathname.replace(/\d{6,}/g, ':id').replace(/reg-\d+/g, ':reg')}`);
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
    if (url.pathname === '/oauth/token') return send(200, { access_token: 'zoom-token', expires_in: 3600 });
    if (req.headers.authorization !== 'Bearer zoom-token') return send(401, { code: 124, message: 'Invalid access token.' });
    let m;
    if (req.method === 'POST' && url.pathname === '/v2/users/me/meetings') {
      const id = z.next++;
      z.meetings.set(String(id), { id, status: 'waiting', settings: body.settings, topic: body.topic, type: body.type, occurrences: Array.from({ length: body.recurrence.end_times }, (_, i) => ({ start_time: days(i, new Date(body.start_time).getTime()), status: 'available' })), registrants: new Map() });
      return send(201, { id, settings: body.settings });
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)$/))) {
      const meeting = z.meetings.get(m[1]);
      if (!meeting) return send(404, { code: 3001, message: `Meeting does not exist: ${m[1]}.` });
      if (req.method === 'GET') return send(200, { id: meeting.id, status: meeting.status, occurrences: meeting.occurrences, settings: meeting.settings });
      if (req.method === 'PATCH') { meeting.occurrences = Array.from({ length: body.recurrence.end_times }, (_, i) => ({ start_time: days(i, new Date(body.start_time).getTime()), status: 'available' })); return send(204); }
      if (req.method === 'DELETE') { z.meetings.delete(m[1]); return send(204); }
    }
    if ((m = url.pathname.match(/^\/v2\/meetings\/(\d+)\/registrants$/)) && req.method === 'POST') {
      const meeting = z.meetings.get(m[1]);
      if (!meeting) return send(404, { code: 3001, message: 'Meeting does not exist.' });
      if (body.email === HOST_EMAIL) return send(400, { code: 3027, message: 'Host can not register' });
      if (!body.first_name) return send(400, { code: 300, message: 'first_name is required' });
      if (!meeting.registrants.has(body.email)) meeting.registrants.set(body.email, { registrant_id: `reg-${++z.reg}`, first_name: body.first_name, last_name: body.last_name || '' });
      const r = meeting.registrants.get(body.email);
      return send(201, { id: meeting.id, registrant_id: r.registrant_id, join_url: `https://zoom.example/w/${meeting.id}?tk=${r.registrant_id}` });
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
  const kofi = await verified('kofi@example.org'); await profile(kofi, 'Kofi');
  const boss = await verified('boss@example.org'); await profile(boss, 'Boss Admin');
  const host = await verified(HOST_EMAIL); await profile(host, 'Room Host');
  const noProfile = await verified('new@example.org');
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
  assert.equal(first.settings.approval_type, 0); assert.equal(first.settings.join_before_host, true); assert.equal(first.settings.waiting_room, false);
  assert.equal(first.settings.registrants_confirmation_email, false); assert.equal(first.occurrences.length, 60);
  assert.deepEqual(await upkeep(env), ['nothing to do']);
  assert.deepEqual(await upkeep(env), ['nothing to do']);
  assert.equal(z.meetings.size, 1, 'upkeep never creates a second room');
  ok('upkeep creates the room once (daily, 60 dates, personal links on, no emails) and then leaves it alone');

  console.log('Joining');
  assert.equal((await call('/join')).status, 401);
  assert.equal((await call('/join', { who: { token: 'not.a.token' } })).status, 401);
  assert.equal((await call('/join', { who: { token: `x.${Buffer.from(JSON.stringify({ user_id: ama.uid })).toString('base64url')}.x` } })).status, 401, 'a made-up token naming a real member is refused');
  assert.equal((await call('/join', { who: noProfile })).json.error, 'no-profile');
  ok('joining needs a real sign-in and a profile');
  const j1 = await call('/join', { who: ama, origin: 'https://site.example' });
  assert.equal(j1.status, 200); assert.match(j1.json.url, /^https:\/\/zoom\.example\/w\/\d+\?tk=reg-1$/);
  assert.equal(j1.headers.get('access-control-allow-origin'), 'https://site.example');
  assert.equal((await call('/join', { who: ama, origin: 'https://elsewhere.example' })).headers.get('access-control-allow-origin'), null);
  assert.deepEqual(first.registrants.get('ama@example.org'), { registrant_id: 'reg-1', first_name: 'Ama Serwaa', last_name: 'Mensah' });
  const before = z.calls.filter((c) => c.endsWith('/registrants')).length;
  assert.equal((await call('/join', { who: ama })).json.url, j1.json.url);
  assert.equal(z.calls.filter((c) => c.endsWith('/registrants')).length, before, 'the second ask is answered from our own record, not by asking Zoom again');
  const j2 = await call('/join', { who: kofi });
  assert.match(j2.json.url, /tk=reg-2$/); assert.deepEqual(first.registrants.get('kofi@example.org'), { registrant_id: 'reg-2', first_name: 'Kofi', last_name: '' });
  assert.deepEqual((await call('/join', { who: host })).json, { host: true });
  assert.equal((await read(ama, `roomLinks/${ama.uid}`)).status, 403, 'a member cannot read links from the database, only ask the bridge for their own');
  ok('each member gets their own link, the same one every time; the room\'s host is told to start it from Zoom');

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
  assert.equal((await hook('meeting.participant_joined', { id: room, uuid: 'u1', participant: { user_id: '101', user_name: 'Ama Serwaa Mensah', registrant_id: 'reg-1', join_time: at(0) } })).status, 200);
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

  console.log(`\n${passed} checks passed`);
} finally {
  zs.close();
}
