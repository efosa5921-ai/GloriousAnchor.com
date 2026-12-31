#!/usr/bin/env node
/**
 * The prayer altar (bridge/altar.js and the members' page) against the Firebase emulators, with a stand-in for the
 * browsers' message services. Run with the emulators up (npm run test:altar does that): no real account is touched.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createECDH, createDecipheriv, hkdfSync, createPublicKey, verify, randomBytes } from 'node:crypto';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { renderMembersPage } from '../scripts/lib/members.js';
import worker, { forgetTokens } from '../bridge/worker.js';
import { tick, nextStart } from '../bridge/altar.js';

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
const val = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : v instanceof Date ? { timestampValue: v.toISOString() } : Number.isInteger(v) ? { integerValue: String(v) } : { arrayValue: { values: v.map(val) } });
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const put = async (who, p, data) => (await fetch(`${DOCS}/${p}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(who.token ? { Authorization: `Bearer ${who.token}` } : who) }, body: JSON.stringify({ fields: fields(data) }) })).status;
const get = async (who, p) => (await fetch(`${DOCS}/${p}`, { headers: who.token ? { Authorization: `Bearer ${who.token}` } : who })).status;
const stored = async (name) => JSON.parse((await (await fetch(`${DOCS}/altar/${name}`, { headers: OWNER })).json()).fields?.json?.stringValue || 'null');
async function person(email, name, over = {}) {
  await post(`${IDT}/accounts:sendOobCode?key=fake`, { requestType: 'EMAIL_SIGNIN', email, continueUrl: 'http://127.0.0.1/members/' });
  const { oobCodes = [] } = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const { json } = await post(`${IDT}/accounts:signInWithEmailLink?key=fake`, { email, oobCode: oobCodes.filter((c) => c.email === email).pop().oobCode });
  const who = { uid: json.localId, token: json.idToken, email };
  assert.equal(await put(OWNER, `members/${who.uid}`, { name, country: 'Ghana', role: 'Member', teams: ['prayer'], email, agreed: true, createdAt: new Date(), updatedAt: new Date(), ...over }), 200);
  return who;
}

// ---- a stand-in for the message services --------------------------------------------------------------------------
const got = []; let gone = false;
const pushes = http.createServer(async (req, res) => { const parts = []; for await (const c of req) parts.push(c); if (gone && req.url.includes('ama')) { res.writeHead(410); return res.end(); } got.push({ url: req.url, headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(201); return res.end(); });
await new Promise((r) => pushes.listen(0, '127.0.0.1', r));
const PUSH = `http://127.0.0.1:${pushes.address().port}`;
const phones = {};
const phone = (name) => { const k = createECDH('prime256v1'); k.generateKeys(); phones[name] = { k, auth: randomBytes(16) }; return { endpoint: `${PUSH}/${name}`, p256dh: k.getPublicKey('base64url'), auth: phones[name].auth.toString('base64url') }; };
function read({ url, body }) {
  const { k, auth } = phones[url.slice(1)]; const ours = body.subarray(21, 86); const salt = body.subarray(0, 16);
  const s = hkdfSync('sha256', k.computeSecret(ours), auth, Buffer.concat([Buffer.from('WebPush: info\0'), k.getPublicKey(), ours]), 32);
  const d = createDecipheriv('aes-128-gcm', Buffer.from(hkdfSync('sha256', s, salt, 'Content-Encoding: aes128gcm\0', 16)), Buffer.from(hkdfSync('sha256', s, salt, 'Content-Encoding: nonce\0', 12)));
  d.setAuthTag(body.subarray(-16)); return JSON.parse(Buffer.concat([d.update(body.subarray(86, -16)), d.final()]).subarray(0, -1).toString());
}

// ---- set up -------------------------------------------------------------------------------------------------------
await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
await fetch(`http://${STORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
forgetTokens();
const BRIDGE_UID = (await readFile(path.join(ROOT, 'firestore.rules'), 'utf8')).match(/request\.auth\.uid == '([^']+)'/)[1];
const env = { FIREBASE_PROJECT: PROJECT, FIREBASE_API_KEY: 'fake', FIRESTORE_API: `http://${STORE}/v1`, IDENTITY_API: IDT, SITE_ORIGINS: 'https://site.example', BRIDGE_EMAIL: 'bridge@example.org', BRIDGE_PASSWORD: 'a-long-test-password', ZOOM_API: `${PUSH}/zoom`, ZOOM_OAUTH: `${PUSH}/oauth`, ZOOM_ACCOUNT_ID: 'a', ZOOM_CLIENT_ID: 'c', ZOOM_CLIENT_SECRET: 's', ZOOM_WEBHOOK_SECRET: 'h' };
assert.equal((await post(`http://${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, { localId: BRIDGE_UID, email: env.BRIDGE_EMAIL, password: env.BRIDGE_PASSWORD }, OWNER)).status, 200);
const call = async (p, who, body) => { const res = await worker.fetch(new Request(`https://bridge.example${p}`, { method: 'POST', headers: who ? { Authorization: `Bearer ${who.token}` } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) }), env); return { status: res.status, ...(await res.json()) }; };
const altar = (who, body) => call('/altar', who, body);
const mine = (v) => v.mine.map((m) => m.id);
const at = (v, id) => v.slots.find((s) => s.id === id);

try {
  const boss = await person('boss@example.org', 'Boss Admin'); assert.equal(await put(OWNER, 'admins/boss@example.org', { since: 'test' }), 200);
  const ama = await person('ama@example.org', 'Ama Mensah'); const kofi = await person('kofi@example.org', 'Kofi Boateng'); const efua = await person('efua@example.org', 'Efua Owusu');
  const pastor = await person('pastor@example.org', 'Pastor John', { role: 'Pastor' }); const paul = await person('paul@example.org', 'Pastor Paul', { teams: ['pastors'] });

  console.log('Before it is opened');
  for (const p of ['altar/book', 'altar/requests', 'altar/devices', 'altar/keys', 'altar/x/y/z']) for (const who of [ama, boss]) { assert.equal(await get(who, p), 403); assert.equal(await put(who, p, { json: '{}' }), 403); }
  ok('nobody but the bridge can read or write the altar\'s records, not even an administrator');
  assert.equal((await altar(null, { do: 'see' })).status, 401); assert.equal((await altar(ama, 'not json')).status, 400);
  const early = await altar(ama, { do: 'see' });
  assert.deepEqual([early.open, early.slots, early.admin], [false, undefined, false]);
  assert.equal((await altar(ama, { do: 'take', slot: '1-03' })).status, 409); assert.equal((await call('/requests', ama, { do: 'see' })).status, 409);
  const plan = await altar(boss, { do: 'see' }); assert.equal(plan.slots.length, 56);
  ok('members see nothing of it, and administrators see 56 three-hour watches');
  for (const what of ['settings', 'open', 'slot', 'leader', 'drop', 'refuse', 'alert', 'notice']) assert.equal((await altar(ama, { do: what, slot: '1-03', part: 'altar', on: true, length: 1, title: 'x', text: 'y' })).status, 403, what);
  assert.equal((await altar(boss, { do: 'constructor' })).status, 400);
  ok('a member cannot do anything that belongs to administrators');

  console.log('Leaders');
  await altar(boss, { do: 'settings', length: 3, places: 2, most: 2 });
  await altar(boss, { do: 'open', part: 'altar', on: true });
  assert.equal((await altar(ama, { do: 'offer', slot: '1-03', on: true })).status, 409);
  assert.equal(at(await altar(pastor, { do: 'offer', slot: '1-03', on: true }), '1-03').offered, true); await altar(paul, { do: 'offer', slot: '1-03', on: true });
  let v = await altar(boss, { do: 'see' }); assert.deepEqual(at(v, '1-03').offers.map((o) => o.name), ['Pastor John', 'Pastor Paul']);
  v = await altar(boss, { do: 'leader', slot: '1-03', uid: pastor.uid, daily: true }); assert.equal(v.slots.filter((s) => s.leader === 'Pastor John').length, 7);
  assert.equal((await altar(boss, { do: 'leader', slot: '1-03', uid: 'nobodyatall' })).status, 409);
  v = await altar(pastor, { do: 'see' }); assert.equal(v.leads.length, 7); assert.equal(v.news[0].kind, 'leader'); assert.equal((await altar(pastor, { do: 'seen' })).news.length, 0);
  ok('pastors can offer to lead, others cannot; an administrator names a leader for one watch or the same hour every day');

  console.log('Choosing and switching');
  const race = await Promise.all([ama, kofi, efua, paul].map((w) => altar(w, { do: 'take', slot: '2-06' })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 200, 409, 409]); assert.equal(race.filter((r) => r.error === 'full').length, 2);
  assert.equal(at(await altar(boss, { do: 'see' }), '2-06').n, 2);
  ok('four people press at once for the last two places: two get in, two are told plainly it is full');
  for (const w of [ama, kofi, efua, paul]) for (const id of mine(await altar(w, { do: 'see' }))) await altar(w, { do: 'leave', slot: id });
  assert.deepEqual(mine(await altar(ama, { do: 'take', slot: '1-03' })), ['1-03']); await altar(kofi, { do: 'take', slot: '1-03' });
  assert.deepEqual(mine(await altar(ama, { do: 'move', from: '1-03', slot: '4-09' })), ['4-09']);
  ok('with room, a change happens at once');
  await altar(efua, { do: 'take', slot: '4-09' });
  v = await altar(kofi, { do: 'move', from: '1-03', slot: '4-09' }); assert.deepEqual(mine(v), ['1-03']); assert.deepEqual(v.wants, [{ from: '1-03', to: '4-09' }]); assert.equal(at(v, '4-09').waiting, 1);
  await altar(ama, { do: 'leave', slot: '4-09' });
  v = await altar(kofi, { do: 'see' }); assert.deepEqual(mine(v), ['4-09']); assert.deepEqual(v.wants, []); assert.deepEqual(v.news, [{ kind: 'moved', from: '1-03', slot: '4-09' }]);
  ok('when it is full the member keeps their watch and waits, and is moved and told when a place comes free');
  await altar(ama, { do: 'take', slot: '5-12' }); await altar(paul, { do: 'take', slot: '5-12' });
  await altar(ama, { do: 'move', from: '5-12', slot: '4-09' }); v = await altar(efua, { do: 'move', from: '4-09', slot: '5-12' });
  assert.deepEqual(mine(v), ['5-12']); assert.deepEqual(mine(await altar(ama, { do: 'see' })), ['4-09']); assert.equal(at(v, '4-09').n, 2); assert.equal(at(v, '5-12').n, 2);
  ok('two members who each want the other\'s full watch exchange places');
  await altar(ama, { do: 'take', slot: '6-00' }); assert.equal((await altar(ama, { do: 'take', slot: '6-03' })).status, 409);
  assert.equal((await altar(ama, { do: 'take', slot: '6-01' })).status, 409, 'not the start of a watch'); assert.equal((await altar(ama, { do: 'take', slot: '__proto__' })).status, 409);
  await altar(ama, { do: 'leave', slot: '6-00' });
  ok('nobody can hold more than the most allowed, or a watch that does not exist');
  v = await altar(kofi, { do: 'see' }); assert.ok(!JSON.stringify(v).includes('Ama') && !JSON.stringify(v).includes(ama.uid)); assert.equal(at(v, '4-09').people, undefined);
  await altar(kofi, { do: 'take', slot: '1-03' }); await altar(kofi, { do: 'away', slot: '1-03', on: true });
  v = await altar(pastor, { do: 'see' }); assert.deepEqual(v.leads.find((l) => l.id === '1-03').people, [{ name: 'Kofi Boateng', country: 'Ghana', away: true }]);
  ok('members never see who else is on a watch; its leader sees names, countries and who will miss the next one');
  v = await altar(boss, { do: 'settings', length: 6, places: 2, most: 2 }); assert.equal(v.slots.length, 28); assert.deepEqual(at(v, '4-06').people.map((p) => p.name), ['Ama Mensah', 'Kofi Boateng']); assert.equal(at(v, '1-00').leader, 'Pastor John');
  await altar(boss, { do: 'settings', length: 3, places: 2, most: 2 });
  ok('changing the length of a watch loses nobody');
  v = await altar(boss, { do: 'drop', slot: '1-00', uid: kofi.uid }); assert.equal(at(v, '1-00').n, 0); assert.equal((await altar(kofi, { do: 'see' })).news.at(-1).kind, 'removed');
  ok('an administrator can take someone off a watch, and they are told');

  console.log('Reminders');
  env.PUSH_TEST_ORIGIN = '';
  for (const endpoint of ['https://evil.example/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://169.254.169.254/', `${PUSH}/x`]) assert.equal((await call('/device', ama, { do: 'on', ...phone('x'), endpoint })).status, 409, endpoint);
  env.PUSH_TEST_ORIGIN = PUSH;
  assert.equal((await call('/device', ama, { do: 'on', ...phone('x'), auth: 'zz' })).status, 409);
  const { key } = await call('/device', ama, { do: 'key' }); assert.equal((await call('/device', kofi, { do: 'key' })).key, key); assert.equal(Buffer.from(key, 'base64url').length, 65);
  assert.deepEqual(await call('/device', ama, { do: 'on', ...phone('ama'), tz: 'Africa/Accra' }), { status: 200, ok: true, sent: true });
  await call('/device', kofi, { do: 'on', ...phone('kofi'), tz: 'America/New_York' }); await call('/device', pastor, { do: 'on', ...phone('pastor'), tz: 'Nowhere/Real' });
  assert.equal(read(got[0]).title, 'Reminders are on');
  const [, jwt, k] = got[0].headers.authorization.match(/^vapid t=([^,]+), k=(.+)$/); const [a, b, sig] = jwt.split('.');
  const raw = Buffer.from(k, 'base64url'); const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${a}.${b}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))); assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, PUSH); assert.equal(k, key);
  ok('a phone is accepted only from the browser makers\' own services, and gets a first message, signed and encrypted');
  // Thursday 06:00: Ama and Kofi are on it after the changes above. Thursday 03:00 belongs to Pastor John.
  await tick(env); got.length = 0; // send what the changes above left waiting
  await altar(boss, { do: 'leader', slot: '4-06', uid: pastor.uid }); await tick(env); got.length = 0;
  await altar(kofi, { do: 'away', slot: '4-06', on: true });
  const start = nextStart('4-06', new Date());
  await tick(env, new Date(+start - 40 * 60e3)); assert.equal(got.length, 0, 'not yet');
  await tick(env, new Date(+start - 29 * 60e3)); await tick(env, new Date(+start - 27 * 60e3));
  assert.deepEqual(got.map((g) => g.url).sort(), ['/ama', '/pastor'], 'once each, and not to the member who is away');
  assert.match(read(got.find((g) => g.url === '/ama')).body, /starts at 6:00\sAM\. Open/); assert.match(read(got.find((g) => g.url === '/pastor')).body, /6:00\sAM GMT/);
  ok('half an hour before a watch its members and leader are reminded once, in their own time, except anyone who is away');
  got.length = 0; await altar(boss, { do: 'alert', on: true }); await call('/device', boss, { do: 'on', ...phone('boss'), tz: 'America/New_York' }); got.length = 0;
  await tick(env, new Date(+start + 5 * 60e3)); assert.equal(got.length, 0);
  await tick(env, new Date(+start + 12 * 60e3)); await tick(env, new Date(+start + 14 * 60e3)); assert.deepEqual(got.map((g) => g.url).sort(), ['/boss', '/pastor']); assert.match(read(got[0]).title, /room is empty/i);
  await put(OWNER, 'room/state', { count: 3, open: true }); got.length = 0; await tick(env, new Date(+start + 3 * 3600e3 + 12 * 60e3)); assert.equal(got.filter((g) => /empty/i.test(read(g).title)).length, 0);
  ok('ten minutes into a watch with nobody in the room, its leader and the administrators who asked are told, once');
  got.length = 0; v = await altar(boss, { do: 'notice', title: 'Fast on Friday', text: 'We fast together.\nCome at six.', days: 3, push: true }); assert.equal(v.notices[0].title, 'Fast on Friday');
  gone = true; await tick(env); assert.equal(got.filter((g) => read(g).title === 'Fast on Friday').length, 3); gone = false;
  assert.ok(!Object.values((await stored('devices')).all).some((d) => d.uid === ama.uid)); assert.equal((await altar(ama, { do: 'see' })).notices[0].text, 'We fast together.\nCome at six.');
  assert.equal((await altar(boss, { do: 'unnotice', id: v.notices[0].id })).notices.length, 0);
  ok('a notice reaches every phone and every member; a phone that no longer wants messages is forgotten');
  await put(OWNER, 'room/state', { count: 0, open: false });
  got.length = 0;
  const many = await stored('devices'); for (let i = 0; i < 80; i++) many.all[`zz${String(i).padStart(3, '0')}`] = { uid: ama.uid, ...phone(`m${i}`), tz: 'UTC', at: '2026-01-01' };
  await put(OWNER, 'altar/devices', { json: JSON.stringify(many) }); await altar(boss, { do: 'notice', title: 'To all', text: 'Everyone', days: 1, push: true });
  for (let i = 0; i < 5; i++) { const n = got.length; await tick(env); assert.ok(got.length - n <= 35); }
  const all = got.filter((g) => read(g).title === 'To all').map((g) => g.url); assert.equal(all.length, 83); assert.equal(new Set(all).size, 83);
  ok('a message to many phones goes out in batches, to each phone exactly once');
  for (const id of Object.keys(many.all)) if (id.startsWith('zz')) delete many.all[id]; await put(OWNER, 'altar/devices', { json: JSON.stringify(many) });

  console.log('Prayer requests');
  await altar(boss, { do: 'open', part: 'requests', on: true });
  const req = (who, body) => call('/requests', who, body);
  let r = await req(ama, { do: 'ask', text: 'Please pray for my mother\'s healing.', anon: true }); const id = r.list[0].id; assert.equal(r.list[0].state, 'waiting');
  assert.equal((await req(kofi, { do: 'see' })).list.length, 0); assert.equal((await req(kofi, { do: 'pray', id })).status, 409); assert.equal((await req(kofi, { do: 'approve', id })).status, 409);
  await req(boss, { do: 'approve', id });
  r = await req(kofi, { do: 'pray', id }); assert.deepEqual([r.list[0].prayed, r.list[0].did, r.list[0].name], [1, true, undefined]); assert.ok(!JSON.stringify(r).includes('Ama') && !JSON.stringify(r).includes(ama.uid));
  assert.equal((await req(kofi, { do: 'pray', id })).list[0].prayed, 1); assert.equal((await req(ama, { do: 'pray', id })).list[0].prayed, 1); assert.equal((await req(kofi, { do: 'approve', id })).status, 403);
  ok('a request waits for an administrator; an anonymous one never names the person to members; each member counts once');
  assert.equal((await req(kofi, { do: 'remove', id })).status, 409); assert.equal((await req(kofi, { do: 'answered', id, text: 'x' })).status, 409);
  await req(ama, { do: 'answered', id, text: 'She is well. Praise God.' }); assert.equal((await req(kofi, { do: 'see' })).list[0].answer, undefined); await req(boss, { do: 'approve-answer', id }); assert.equal((await req(kofi, { do: 'see' })).list[0].answer.text, 'She is well. Praise God.');
  await req(kofi, { do: 'report', id }); assert.equal((await req(efua, { do: 'see' })).list.length, 0); assert.equal((await req(boss, { do: 'see' })).list[0].reported, 1); await req(boss, { do: 'approve', id }); assert.equal((await req(efua, { do: 'see' })).list.length, 1);
  ok('a testimony is read first too; a reported request comes down until an administrator has looked');
  await req(efua, { do: 'ask', text: 'For the leaders only, please.', who: 'leaders' });
  assert.equal((await req(kofi, { do: 'see' })).list.length, 1); assert.equal((await req(pastor, { do: 'see' })).list.length, 2);
  for (let i = 0; i < 2; i++) await req(efua, { do: 'ask', text: `Another request ${i}` }); assert.equal((await req(efua, { do: 'ask', text: 'One too many' })).status, 409);
  await tick(env, new Date(Date.now() + 32 * 864e5)); assert.equal((await stored('requests')).list.length, 0);
  ok('a leaders-only request reaches only leaders; three at a time each; they are deleted after thirty days');

  console.log('Deleting an account');
  await req(ama, { do: 'ask', text: 'A request to be removed' }); await call('/device', ama, { do: 'on', ...phone('ama'), tz: 'UTC' }); await altar(paul, { do: 'wait', slot: '4-06' });
  await altar(kofi, { do: 'see' }); assert.equal((await call('/forget', ama, {})).status, 200); assert.equal((await call('/forget', pastor, {})).status, 200);
  for (const name of ['book', 'devices', 'requests']) { const s = JSON.stringify(await stored(name)); assert.ok(!s.includes(ama.uid) && !s.includes(pastor.uid) && !s.includes('Ama') && !s.includes('Pastor John'), `${name} holds nothing of them`); }
  assert.deepEqual(mine(await altar(paul, { do: 'see' })).includes('4-06'), true);
  ok('everything about them is removed, and their place goes to the next person waiting');

  if (!process.env.NO_BROWSER) await page({ boss, paul });
  console.log(`\n${passed} checks passed`);
} finally { pushes.close(); }

// ---- the page, in a browser ---------------------------------------------------------------------------------------
async function page({ paul }) {
  console.log("The members' page");
  const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
  const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
  const listen = (handler) => new Promise((resolve) => { const server = http.createServer(handler); server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })); });
  let refuse = false;
  const bridge = await listen(async (q, res) => { let raw = ''; for await (const c of q) raw += c; if (refuse && q.url === '/altar' && q.method === 'POST') { res.writeHead(503, { 'Access-Control-Allow-Origin': q.headers.origin, 'Content-Type': 'application/json' }); return res.end('{"error":"rules","message":"Not published"}'); } const out = await worker.fetch(new Request(`${bridge.url}${q.url}`, { method: q.method, headers: q.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(q.method) ? undefined : raw }), env); res.writeHead(out.status, Object.fromEntries(out.headers)); return res.end(await out.text()); });
  const site = { name: 'Glorious Anchor', network: 'Glorious Anchor International Network (GAIN)', contactEmail: 'info@example.org', membersApproval: false, prayerRoom: { bridge: bridge.url, preview: true }, firebase: { apiKey: 'fake', authDomain: 'x', projectId: PROJECT, appId: '1:1:web:1' } };
  const web = await listen(async (q, res) => { const u = new URL(q.url, 'http://x'); try { if (u.pathname === '/members/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(renderMembersPage(site, { emulator: { auth: AUTH, firestore: STORE } })); } const f = path.join(ROOT, 'src', path.normalize(u.pathname)); const data = await readFile(f); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); return res.end(data); } catch { res.writeHead(404); return res.end(); } });
  env.SITE_ORIGINS = web.url; site.url = web.url;
  const b = await chromium.launch(); const errors = [];
  const shot = async (pg, name) => { if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await pg.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };
  const signIn = async (email, options) => {
    const pg = await (await b.newContext(options)).newPage(); pg.setDefaultTimeout(12000);
    pg.on('pageerror', (e) => errors.push(String(e))); pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await pg.goto(`${web.url}/members/`); await pg.fill('#mEmail', email); await pg.click('#mEmailForm button'); await pg.locator('#mLinkSent').waitFor();
    const { oobCodes = [] } = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
    await pg.goto(oobCodes.filter((c) => c.email === email).pop().oobLink); await pg.locator('#mHome').waitFor();
    return pg;
  };
  const status = (pg, t) => pg.locator('#mStatus').filter({ hasText: t }).waitFor();
  const fits = async (pg, what) => assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${what}: no sideways scrolling`);
  try {
    await person('zola@example.org', 'Zola Adeyemi'); const boss2 = 'boss@example.org';
    const ad = await signIn(boss2, { viewport: { width: 1000, height: 900 }, timezoneId: 'America/New_York' });
    await ad.locator('#mTabs button', { hasText: 'Prayer altar' }).click();
    ad.on('dialog', (d) => d.accept()); await ad.click('#aModes [data-mode="one"]');
    const s = ad.locator('[data-slot]').nth(2); const id = await s.getAttribute('data-slot');
    await s.locator('button', { hasText: /^Manage/ }).click(); await ad.selectOption('#aLeader', { label: 'Pastor Paul (Ghana)' }); await ad.fill('#aName', 'Dawn watch'); await ad.fill('#aPlaces', '1'); await ad.click('.altar__manage .btn'); await status(ad, 'Saved.');
    assert.match(await ad.locator(`[data-slot="${id}"]`).innerText(), /Dawn watch\s+Led by Pastor Paul\s+0 of 1 places/); await shot(ad, 'altar-1-admin'); await fits(ad, 'administrator');
    ok('an administrator names a leader, a group and its places from the timetable');

    const z = await signIn('zola@example.org', { viewport: { width: 360, height: 780 }, timezoneId: 'Asia/Kolkata' });
    z.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'He has done it.' : undefined));
    await z.locator('#mTimes').waitFor(); assert.equal(await z.locator('#mTabs button', { hasText: "Today" }).isVisible(), false, 'the guide is not open yet'); assert.equal(await z.locator('#hNoticeForm').isVisible(), false); assert.equal(await z.locator('#mRoom').isVisible(), false);
    await shot(z, 'altar-2-home'); await z.click('#mTimes .btn'); await z.click('#aModes [data-mode="one"]'); assert.equal(await z.locator('#aSetup').isVisible(), false);
    assert.match(await z.locator('#aSlots').innerText(), /:30/, 'India is half an hour off, and the times say so');
    await z.locator('[data-slot] .btn', { hasText: 'Choose' }).first().click(); await status(z, 'You are on the prayer watch'); assert.ok(await z.locator('#mStatus').evaluate((n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }), 'the answer is in sight, though the button was far down the page'); assert.doesNotMatch(await z.locator('#mHome').innerText(), /\b(null|undefined|NaN|Invalid)\b/); assert.equal(await z.locator('.altar__mine li').count(), 1);
    await shot(z, 'altar-3-chosen'); await fits(z, 'timetable');
    ok('a member on a small phone sees watches in their own time zone and chooses one');
    await z.locator('.altar__mine button', { hasText: 'Change' }).click(); await z.locator('.altar__day').nth(3).click(); await z.locator('[data-slot] .btn', { hasText: 'Change to this' }).first().click(); await status(z, 'Done. You are now on'); assert.equal(await z.locator('.altar__mine li').count(), 1); assert.equal(await z.locator('#aChanging').isVisible(), false);
    await z.locator('.altar__mine button', { hasText: 'I cannot make the next one' }).click(); await status(z, 'Thank you for telling us'); await z.locator('.altar__mine button', { hasText: 'I can make it after all' }).click(); await status(z, 'You are expected');
    const [file] = await Promise.all([z.waitForEvent('download'), z.locator('button', { hasText: 'Add my times to my calendar' }).click()]); const ics = await readFile(await file.path(), 'utf8'); assert.match(ics, /DTSTART:\d{8}T\d{6}Z\r\n[\s\S]*RRULE:FREQ=WEEKLY[\s\S]*TRIGGER:-PT30M/);
    ok('they change it for another, say they will miss one, and add it to their calendar');
    // Somebody else fills a one-place watch; Zola asks to change to it and is moved when it comes free.
    const k = await person('kwame@example.org', 'Kwame Asante'); assert.equal((await altar(k, { do: 'take', slot: id })).status, 200); await z.reload(); await z.locator('#mHome').waitFor(); await z.locator('.altar__mine li').waitFor();
    await z.locator('.altar__mine button', { hasText: 'Change' }).click();
    for (let i = 0; i < 7 && !(await z.locator(`[data-slot="${id}"]`).count()); i++) await z.locator('.altar__day').nth(i).click();
    await z.locator(`[data-slot="${id}"] .btn`, { hasText: 'Ask to change' }).click(); await status(z, 'on the waiting list'); assert.match(await z.locator('#aMine').innerText(), /Waiting to change to/); await shot(z, 'altar-4-waiting');
    await altar(k, { do: 'leave', slot: id }); await z.reload(); await z.locator('.altar__news').filter({ hasText: 'Your watch has been changed' }).waitFor(); await z.locator('.altar__news button').click(); await z.locator('.altar__news').waitFor({ state: 'detached' });
    ok('asking for a full watch puts them on the waiting list, and the page tells them when they have it');
    const lead = await signIn(paul.email, { viewport: { width: 390, height: 844 } }); await lead.locator('#mTabs button', { hasText: 'Prayer altar' }).click(); assert.match(await lead.locator('#aLeads').innerText(), /Zola Adeyemi/); await fits(lead, 'leader');
    await lead.emulateMedia({ colorScheme: 'dark' }); await shot(lead, 'altar-7-leader-dark');
    ok('the pastor who leads the watch sees who is in the group');

    await z.locator('#mTabs button', { hasText: 'Requests' }).click(); await z.fill('#rText', 'Pray for <b>my</b> exams.'); await z.locator('#rForm .btn').click(); await status(z, 'An administrator reads each request');
    await ad.locator('#mTabs button', { hasText: 'Requests' }).click(); await ad.locator('#rQueue button', { hasText: 'Show it to members' }).click(); await status(ad, 'Members can now see it'); await ad.locator('#rList .btn', { hasText: 'I prayed' }).click(); await status(ad, 'Thank you for praying'); assert.match(await ad.locator('#rList').innerText(), /<b>my<\/b> exams/, 'shown as typed, never as code');
    await z.locator('#mTabs button', { hasText: 'Requests' }).click(); await z.locator('#rList').filter({ hasText: '1 person prayed' }).waitFor(); await z.locator('#rList button', { hasText: 'God has answered this' }).click(); await z.locator('#rList .altar__answer').waitFor(); await shot(z, 'altar-5-requests'); await fits(z, 'requests');
    ok('a request is asked, read, prayed for and answered on the page');
    await ad.locator('#mTabs button', { hasText: "Today" }).click(); await ad.locator('.altar__verse').waitFor(); await ad.locator('#gGate button').click(); await status(ad, 'Every member can see it now');
    await ad.locator('#mTabs button', { hasText: 'Home' }).click(); await ad.fill('#nTitle', 'Fast on Friday'); await ad.fill('#nText', 'We fast together.'); await ad.locator('#hNoticeForm .btn').click(); await status(ad, 'Your notice is up');
    await z.goto("about:blank"); await z.goto(`${web.url}/members/#guide`); await z.locator('.altar__verse').waitFor(); assert.equal(await z.locator('.altar__points li').count(), 3); await shot(z, 'altar-6-guide'); await z.locator('#mTabs button', { hasText: 'Home' }).click(); await z.locator('.altar__notice', { hasText: 'Fast on Friday' }).waitFor(); assert.equal(await z.locator('.altar__notice button').count(), 0);
    ok('an administrator opens the daily guide and puts up a notice; members see both');
    const { uid } = (await (await fetch(`${DOCS}/members`, { headers: OWNER })).json()).documents.map((d) => ({ uid: d.name.split('/').pop(), email: d.fields.email.stringValue })).find((m) => m.email === 'zola@example.org');
    const t = new Date(Date.now() - 2 * 864e5); await put(OWNER, 'attendance/zola1', { uid, guest: false, name: 'Zola', joinAt: t, leaveAt: new Date(+t + 80 * 60e3), seconds: 4800, open: false, day: t.toISOString().slice(0, 10) });
    await z.reload(); await z.locator('#mTabs button', { hasText: 'Prayer altar' }).click(); await z.locator('#aRecordText').filter({ hasText: 'on 1 day, for 1 hour 20 minutes in all' }).waitFor();
    ok('a member sees their own record for the last thirty days');
    refuse = true; await z.reload(); await z.locator('#mHome').waitFor(); await z.waitForTimeout(800); assert.equal(await z.locator('#mTabs').isVisible(), false); assert.equal(await z.locator('#mFacts').isVisible(), true); assert.equal(await z.locator('#mStatus').isVisible(), false);
    await ad.reload(); await status(ad, 'access rules still have to be published');
    ok('until the access rules are published members notice nothing, and administrators are told why');
    assert.deepEqual(errors, []); ok('the pages ran without errors');
  } catch (e) {
    for (const c of b.contexts()) for (const pg of c.pages()) console.log(`  page says: "${await pg.textContent('#mStatus').catch(() => '?')}"`);
    console.log('  page errors:', errors); throw e;
  } finally { await b.close(); bridge.server.close(); web.server.close(); }
}
