import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../bridge/worker.js';
import { altar, onDuty } from '../bridge/altar.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// The host key goes to the leader of the watch going on now, and to nobody else. The key here is made up.
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
let s; let P;
async function fresh() {
  held.clear(); s = fakeStore(); globalThis.fetch = s.answer;
  P = { boss: s.admin(s.person('bossuid', 'Boss')), john: s.person('johnuid', 'John'), ama: s.person('amauid1', 'Ama') };
}
const press = async (who, body = {}) => {
  const token = `a.${Buffer.from(JSON.stringify({ user_id: P[who].uid })).toString('base64url')}.c`;
  const res = await worker.fetch(new Request('https://bridge.example/host-key', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), s.env); return { status: res.status, json: await res.json(), cache: res.headers.get('cache-control') };
};
const watch = (d) => `${d.getUTCDay()}-${String(Math.floor(d.getUTCHours() / 3) * 3).padStart(2, '0')}`;

test('the leader has it from ten minutes before their watch until its end, also past midnight', async () => {
  await fresh(); const T = (t) => new Date(`2027-01-0${t}:00Z`); await altar(s.env, P.boss, { do: 'settings', length: 3, first: 2, places: 20, most: 5 }, T('4T10:00'));
  await altar(s.env, P.boss, { do: 'leader', slot: '1-23', uid: P.john.uid }, T('4T10:00'));
  for (const [t, yes] of [['4T22:49', false], ['4T22:50', true], ['4T23:30', true], ['5T01:59', true], ['5T02:00', false], ['5T23:30', false]]) assert.equal(await onDuty(s.env, P.john.uid, T(t)), yes, t);
  assert.equal(await onDuty(s.env, P.boss.uid, T('4T23:30')), false);
});

test('only the leader on duty is given it: not members of the watch, administrators, other leaders or strangers', async () => {
  await fresh(); await altar(s.env, P.boss, { do: 'open', part: 'altar', on: true });
  await altar(s.env, P.boss, { do: 'leader', slot: watch(new Date()), uid: P.john.uid }); await altar(s.env, P.ama, { do: 'take', slot: watch(new Date()) });
  await altar(s.env, P.boss, { do: 'leader', slot: watch(new Date(Date.now() + 36 * 3600e3)), uid: P.boss.uid });
  assert.match((await press('john')).json.message, /not been entered/); assert.deepEqual((await press('boss', { do: 'save', key: '000 111' })).json.saved, true);
  for (const who of ['ama', 'boss']) { const r = await press(who); assert.equal(r.status, 403); assert.ok(!JSON.stringify(r.json).includes('000111')); }
  const r = await press('john'); assert.deepEqual([r.status, r.json, r.cache], [200, { key: '000111' }, 'no-store']);
  assert.equal((await worker.fetch(new Request('https://bridge.example/host-key', { method: 'POST' }), s.env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://bridge.example/host-key'), s.env)).status, 404);
});

test('only an administrator enters, changes and removes it, and it is never sent back to them', async () => {
  await fresh(); await altar(s.env, P.boss, { do: 'leader', slot: watch(new Date()), uid: P.john.uid });
  for (const body of [{ do: 'save', key: '123456' }, { do: 'state' }, { do: 'remove' }]) assert.equal((await press('john', body)).status, 403);
  for (const key of ['12345', 'abcdef', '12345678901', '', null, { a: 1 }]) assert.equal((await press('boss', { do: 'save', key })).status, 409);
  assert.equal((await press('boss', { do: 'state' })).json.saved, false);
  for (const body of [{ do: 'save', key: '222333' }, { do: 'state' }]) { const r = await press('boss', body); assert.equal(r.json.saved, true); assert.ok(r.json.at); assert.ok(!JSON.stringify(r.json).includes('222333')); }
  await press('boss', { do: 'save', key: '444555' }); assert.equal((await press('john')).json.key, '444555');
  assert.equal((await press('boss', { do: 'remove' })).json.saved, false); assert.equal((await press('john')).status, 409); assert.equal((await press('boss', { do: 'other' })).status, 400);
});

test('the box for the key has no name, so a page whose script is missing or old can never put the key in an address', async () => {
  const markup = await (await import('node:fs/promises')).readFile(new URL('../scripts/lib/altar.js', import.meta.url), 'utf8');
  const box = markup.match(/<input id="kKey"[^>]*>/)[0]; assert.ok(!/\sname=/.test(box));
});
