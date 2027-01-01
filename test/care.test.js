/* What visitors send without signing in, the administrators' desk, and the public prayer clock. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../bridge/worker.js';
import { altar, tick, desk, keptWatches } from '../bridge/altar.js';
import { held } from '../bridge/store.js';
import { tidyCare } from '../bridge/care.js';
import { fakeStore } from './fake-store.js';

const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
let s; let P; let mails;
function fresh() {
  held.clear(); s = fakeStore(); mails = [];
  Object.assign(s.env, { MAIL_API: 'http://mail.test', MAIL_FROM: 'GAIN <r@mail.example>', MAIL_REPLY: 'office@example.org', RESEND_API_KEY: 'k' });
  globalThis.fetch = async (url, init) => { if (String(url).startsWith('http://mail.test')) { mails.push(...JSON.parse(init.body)); return Response.json({ data: [] }); } return s.answer(url, init); };
  P = { boss: s.admin(s.person('bossuid', 'Boss')), ama: s.person('amauid1', 'Ama') };
}
const post = (body, { origin = 'https://site.example', ip = '1.2.3.4' } = {}) => worker.fetch(new Request('https://b.example/care', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }), s.env);
const get = async (path) => (await worker.fetch(new Request(`https://b.example${path}`), s.env)).json();
const kept = () => { const d = s.all('altar').find((x) => x.id === 'care'); return d ? JSON.parse(d.json) : { list: [] }; };
const good = { kind: 'prayer', name: 'Esi', country: 'Ghana', contact: 'esi@example.org', text: 'Please pray for my mother.', agree: true };

test('a request for prayer is kept for administrators only, and our mailbox is told without any details', async () => {
  fresh(); assert.equal((await post(good)).status, 200);
  assert.equal(kept().list.length, 1); assert.ok(!JSON.stringify(kept()).includes('1.2.3.4'));
  assert.equal(mails.length, 1); assert.equal(mails[0].to[0], 'office@example.org'); assert.ok(!/Esi|mother|esi@/.test(JSON.stringify(mails)));
  await post({ ...good, kind: 'decision', text: '' }); assert.equal(kept().list.length, 2); assert.equal(mails.length, 1); // not one email for each
  await assert.rejects(desk(s.env, P.ama, { do: 'see' }), /Only administrators/);
  assert.equal((await desk(s.env, P.boss, { do: 'see' })).list[1].contact, 'esi@example.org');
  assert.deepEqual(await get('/testimonies'), { list: [] });
});

test('what is incomplete, from elsewhere, or from a robot is not kept', async () => {
  fresh();
  for (const [b, o, status] of [[{ ...good, name: ' ' }, {}, 409], [{ ...good, text: '' }, {}, 409], [{ ...good, agree: 'yes' }, {}, 409], [{ ...good, kind: 'spam' }, {}, 400], [good, { origin: 'https://evil.example' }, 403], [good, { origin: '' }, 403], [{ ...good, website: 'http://x' }, {}, 200]]) assert.equal((await post(b, o)).status, status);
  assert.equal(kept().list.length, 0);
});

test('one connection, and everybody together, can only send so much in a day', async () => {
  fresh(); for (let i = 0; i < 15; i++) assert.equal((await post(good)).status, 200);
  assert.equal((await post(good)).status, 429); assert.equal((await post(good, { ip: '5.6.7.8' })).status, 200);
});

test('a testimony is public only once approved, without contact details, or the name if so asked', async () => {
  fresh(); await post({ ...good, kind: 'testimony', anon: true, text: 'God healed me.' });
  const { list: [x] } = await desk(s.env, P.boss, { do: 'see' }); assert.deepEqual((await get('/testimonies')).list, []);
  await desk(s.env, P.boss, { do: 'approve', id: x.id }); const shown = (await get('/testimonies')).list;
  assert.equal(shown[0].text, 'God healed me.'); assert.equal(shown[0].name, undefined); assert.ok(!/Esi|esi@/.test(JSON.stringify(shown)));
  await desk(s.env, P.boss, { do: 'hide', id: x.id }); assert.deepEqual((await get('/testimonies')).list, []);
  await post(good); const p = kept().list.find((y) => y.kind === 'prayer'); await assert.rejects(desk(s.env, P.boss, { do: 'approve', id: p.id })); // a prayer can never be shown
});

test('old messages are deleted, approved testimonies stay, and our mailbox hears of those still waiting', async () => {
  fresh(); await post(good); await post({ ...good, kind: 'testimony' }); await post({ ...good, kind: 'decision' }); const l = kept().list; const id = (k) => l.find((x) => x.kind === k).id;
  await desk(s.env, P.boss, { do: 'approve', id: id('testimony') }); await desk(s.env, P.boss, { do: 'done', id: id('decision') }); const later = (d) => new Date(Date.now() + d * 864e5);
  mails = []; await tidyCare(s.env, later(1)); assert.match(mails[0].text, /^1 message is still waiting/);
  await tidyCare(s.env, later(31)); assert.deepEqual(kept().list.map((x) => x.kind).sort(), ['prayer', 'testimony']);
  await tidyCare(s.env, later(61)); assert.deepEqual(kept().list.map((x) => x.kind), ['testimony']);
});

test('the clock says which watches are kept, never by whom, and only once the altar is open', async () => {
  fresh(); const T = (x) => new Date(`2027-01-${x}:00.000Z`); await altar(s.env, P.boss, { do: 'settings', length: 3, first: 2, places: 20, most: 5 }, T('01T00:10'));
  assert.deepEqual(await get('/watch'), { open: false });
  await altar(s.env, P.boss, { do: 'open', part: 'altar', on: true }, T('01T00:10')); await altar(s.env, P.ama, { do: 'take', slot: '1-05' }, T('01T00:10')); await altar(s.env, P.boss, { do: 'leader', slot: '1-08', uid: P.ama.uid }, T('01T00:10'));
  held.clear(); const w = await get('/watch'); assert.equal(w.length, 3); assert.equal(w.first, 2); assert.ok(!/ama/i.test(JSON.stringify(w)));
  assert.deepEqual(keptWatches(s.book(), T('02T00:00')), ['1-05', '1-08']);
  await altar(s.env, P.ama, { do: 'away', slot: '1-05', on: true }, T('02T00:00')); assert.deepEqual(keptWatches(s.book(), T('02T00:00')), ['1-08']);
  await post(good); await tick(s.env, T('04T00:02')); // the daily tidying runs with the rest
});
