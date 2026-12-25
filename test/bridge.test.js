import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import worker from '../bridge/worker.js';

// What the bridge decides before it speaks to Firestore or Zoom. The rest is in test/bridge.e2e.mjs (npm run test:bridge).
const env = { SITE_ORIGINS: 'https://gloriousanchor.com,https://www.gloriousanchor.com', ZOOM_WEBHOOK_SECRET: 'hook', FIREBASE_PROJECT: 'demo' };
const call = async (path, init = {}, e = env) => { const res = await worker.fetch(new Request(`https://bridge.example${path}`, init), e); return { status: res.status, json: await res.json().catch(() => null), headers: res.headers }; };
const signed = (raw, { secret = 'hook', age = 0 } = {}) => {
  const ts = String(Math.floor(Date.now() / 1000) - age);
  return { method: 'POST', body: raw, headers: { 'x-zm-request-timestamp': ts, 'x-zm-signature': `v0=${createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex')}` } };
};

test('the bridge answers only the site', async () => {
  const ours = await call('/join', { method: 'OPTIONS', headers: { Origin: 'https://gloriousanchor.com' } });
  assert.equal(ours.status, 204);
  assert.equal(ours.headers.get('access-control-allow-origin'), 'https://gloriousanchor.com');
  assert.match(ours.headers.get('access-control-allow-headers'), /Authorization/);
  const other = await call('/join', { method: 'OPTIONS', headers: { Origin: 'https://gloriousanchor.com.evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  assert.equal((await call('/anything-else', { method: 'POST' })).status, 404);
  assert.equal((await call('/join')).status, 404, 'joining is never a plain link that could be shared');
});

test('joining and forgetting need a sign-in', async () => {
  for (const path of ['/join', '/forget']) {
    assert.equal((await call(path, { method: 'POST' })).json.error, 'signed-out');
    assert.equal((await call(path, { method: 'POST', headers: { Authorization: 'Bearer nonsense' } })).status, 401);
    assert.equal((await call(path, { method: 'POST', headers: { Authorization: `Bearer a.${Buffer.from('{"user_id":"../../admins/x"}').toString('base64url')}.c` } })).status, 401, 'an account id is letters and digits only');
  }
});

test('messages are accepted only from Zoom', async () => {
  const raw = JSON.stringify({ event: 'endpoint.url_validation', payload: { plainToken: 'p1' } });
  const good = await call('/zoom/webhook', signed(raw));
  assert.deepEqual(good.json, { plainToken: 'p1', encryptedToken: createHmac('sha256', 'hook').update('p1').digest('hex') });
  assert.equal(good.headers.get('access-control-allow-origin'), null);
  assert.equal((await call('/zoom/webhook', signed(raw, { secret: 'guess' }))).json.error, 'bad-signature');
  assert.equal((await call('/zoom/webhook', signed(raw, { age: 3600 }))).json.error, 'stale');
  assert.equal((await call('/zoom/webhook', { method: 'POST', body: raw })).status, 401);
  const tampered = signed(raw); tampered.body = raw.replace('p1', 'p2');
  assert.equal((await call('/zoom/webhook', tampered)).status, 401);
  assert.equal((await call('/zoom/webhook', signed(raw), { ...env, ZOOM_WEBHOOK_SECRET: '' })).status, 503, 'without the secret nothing is accepted');
});

test('the rules name the bridge account, and the settings file holds no secret', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /function bridge\(\) \{\s*return request\.auth != null && request\.auth\.uid == '[A-Za-z0-9]{20,40}';/);
  for (const c of ['bridge', 'roomLinks', 'registrants']) assert.match(rules, new RegExp(`match /${c}/\\{\\w+\\} \\{\\s*allow read, write: if bridge\\(\\);`), `${c} is the bridge's alone`);
  const toml = await readFile(new URL('../bridge/wrangler.toml', import.meta.url), 'utf8');
  assert.ok(!/SECRET\s*=|PASSWORD\s*=|ZOOM_ACCOUNT_ID\s*=|ZOOM_CLIENT_ID\s*=/.test(toml));
  assert.match(toml, /ROOM_AUTOCREATE = "(true|false)"/);
});
