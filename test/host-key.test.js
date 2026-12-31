import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../bridge/worker.js';
import { altar, onDuty } from '../bridge/altar.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// The host key goes to the leader of the watch going on now, and to nobody else. The key here is made up.
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
let s; let P; let zoom; let asked;
async function fresh() {
  held.clear(); s = fakeStore(); asked = 0; zoom = { status: 200, data: { id: 'h', email: 'host@example.org', host_key: '000111' } };
  Object.assign(s.env, { ZOOM_API: 'http://zoom.test/v2', ZOOM_OAUTH: 'http://zoom.test/oauth', ZOOM_CLIENT_ID: 'c', ZOOM_CLIENT_SECRET: 's', ZOOM_ACCOUNT_ID: 'a' });
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('http://zoom.test/oauth')) return Response.json({ access_token: 'z', expires_in: 3600 });
    if (String(url) === 'http://zoom.test/v2/users/me') { asked++; return Response.json(zoom.data, { status: zoom.status }); }
    return s.answer(url, init);
  };
  P = { boss: s.admin(s.person('bossuid', 'Boss')), john: s.person('johnuid', 'John'), ama: s.person('amauid1', 'Ama') };
}
const press = async (who) => {
  const token = `a.${Buffer.from(JSON.stringify({ user_id: P[who].uid })).toString('base64url')}.c`;
  const res = await worker.fetch(new Request('https://bridge.example/host-key', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' }), s.env); return { status: res.status, json: await res.json(), cache: res.headers.get('cache-control') };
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
  for (const who of ['ama', 'boss']) { const r = await press(who); assert.equal(r.status, 403); assert.ok(!JSON.stringify(r.json).includes('000111')); }
  assert.equal(asked, 0, 'Zoom is not even asked');
  const r = await press('john'); assert.deepEqual([r.status, r.json, r.cache], [200, { key: '000111' }, 'no-store']);
  zoom.data.host_key = '222333'; assert.equal((await press('john')).json.key, '222333', 'a changed key shows at once');
  assert.equal((await worker.fetch(new Request('https://bridge.example/host-key', { method: 'POST' }), s.env)).status, 401);
  assert.equal((await worker.fetch(new Request('https://bridge.example/host-key'), s.env)).status, 404);
});

test('when Zoom does not give it, the page is told so and nothing leaks', async () => {
  await fresh(); await altar(s.env, P.boss, { do: 'leader', slot: watch(new Date()), uid: P.john.uid });
  for (const z of [{ status: 200, data: { id: 'h' } }, { status: 400, data: { code: 4711, message: 'no scope 000111' } }]) { zoom = z; const quiet = console.error; console.error = (m) => assert.ok(!String(m).includes('000111')); const r = await press('john'); console.error = quiet; assert.equal(r.status, 502); assert.match(r.json.message, /Something went wrong/); assert.ok(!JSON.stringify(r.json).includes('000111')); }
});
