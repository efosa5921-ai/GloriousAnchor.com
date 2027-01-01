/* Reminders by email: who gets one, once only, and how they are stopped. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { altar, mail, tick, forgetAltar } from '../bridge/altar.js';
import worker from '../bridge/worker.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
const T = (x) => new Date(`2027-01-${x}:00.000Z`); // 4 January 2027 is a Monday
let s; let P; let calls; let answer;
async function fresh(on = true) {
  held.clear(); s = fakeStore(); calls = []; answer = () => Response.json({ data: [] });
  Object.assign(s.env, { MAIL_API: 'http://mail.test', BRIDGE_URL: 'https://b.example', MAIL_FROM: 'GAIN <r@mail.example>', MAIL_REPLY: 'i@example.org', ...(on ? { RESEND_API_KEY: 'k' } : {}) });
  globalThis.fetch = async (url, init) => { if (String(url).startsWith('http://mail.test')) { calls.push({ url: String(url), key: init.headers['Idempotency-Key'], body: JSON.parse(init.body) }); return answer(); } return s.answer(url, init); };
  P = { boss: s.admin(s.person('bossuid', 'Boss')) }; for (const n of ['ama', 'kofi', 'esi']) P[n] = s.person(`${n}uid1`, n);
  await altar(s.env, P.boss, { do: 'settings', length: 3, first: 2, places: 20, most: 5 }, T('01T00:10')); await altar(s.env, P.boss, { do: 'open', part: 'altar', on: true }, T('01T00:10'));
  for (const n of ['ama', 'kofi']) await altar(s.env, P[n], { do: 'take', slot: '1-05' }, T('01T00:10'));
}
const book = () => JSON.parse(s.all('altar').find((d) => d.id === 'mail').json).all;
const run = async (a, b) => { for (let t = +a; t <= +b; t += 120e3) await tick(s.env, new Date(t)); };
const sentTo = () => calls.flatMap((c) => c.body.map((m) => m.to[0])).sort();

test('everybody with a prayer time is emailed once, half an hour before, in their own time', async () => {
  await fresh(); await mail(s.env, P.ama, { do: 'see', tz: 'America/New_York' }); await mail(s.env, P.kofi, { do: 'see', tz: 'nonsense' });
  await run(T('04T04:00'), T('04T04:28')); assert.equal(calls.length, 0);
  await run(T('04T04:30'), T('04T05:20')); assert.equal(calls.length, 1); assert.deepEqual(sentTo(), ['amauid1@example.org', 'kofiuid1@example.org']);
  const [a, k] = calls[0].body; assert.match(a.text, /Monday (at )?12:00.AM your time \(5:00.AM GMT\)\./); assert.match(k.text, /Monday (at )?5:00.AM GMT\./); assert.match(a.html, /stop-email\?k=[0-9a-f]{32}/); assert.ok(!a.text.includes('kofi')); assert.equal(a.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual(s.book().mail, []);
});

test('no email to those who turned it off, who will be away, or who have no prayer time; and it can be turned on again', async () => {
  await fresh(); await mail(s.env, P.ama, { do: 'set', on: false }); await mail(s.env, P.kofi, { do: 'see' }); await mail(s.env, P.esi, { do: 'see' });
  assert.equal(book()[P.esi.uid], undefined); assert.equal((await mail(s.env, P.ama, { do: 'see', tz: 'Africa/Lagos' })).on, false);
  await altar(s.env, P.kofi, { do: 'away', slot: '1-05', on: true }, T('03T00:00')); await run(T('04T04:30'), T('04T04:40')); assert.deepEqual(sentTo(), []);
  assert.equal((await mail(s.env, P.ama, { do: 'set', on: true })).on, true); await run(T('11T04:30'), T('11T04:34')); assert.deepEqual(sentTo(), ['amauid1@example.org', 'kofiuid1@example.org']);
});

test('a leader who has not opened the page since is found when an administrator opens it', async () => {
  await fresh(); await altar(s.env, P.boss, { do: 'leader', slot: '1-08', uid: P.esi.uid }, T('01T00:10')); await mail(s.env, P.boss, { do: 'see', tz: 'UTC' });
  await run(T('04T07:30'), T('04T07:34')); assert.deepEqual(sentTo(), ['esiuid1@example.org']);
});

test('a fault is tried again with the same key and the same words, until the watch begins; a refusal is not', async () => {
  await fresh(); await mail(s.env, P.ama, { do: 'see', tz: 'UTC' }); answer = () => Response.json({ name: 'x' }, { status: 503 });
  await run(T('04T04:30'), T('04T04:34')); assert.equal(calls.length, 3); assert.equal(new Set(calls.map((c) => c.key + JSON.stringify(c.body))).size, 1);
  answer = () => Response.json({ data: [] }); await run(T('04T04:36'), T('04T04:50')); assert.equal(calls.length, 4);
  await fresh(); await mail(s.env, P.ama, { do: 'see' }); answer = () => Response.json({ name: 'validation_error' }, { status: 422 }); await run(T('04T04:30'), T('04T04:50')); assert.equal(calls.length, 1);
});

test('the link in the email asks first, then stops them, without signing in', async () => {
  await fresh(); await mail(s.env, P.ama, { do: 'see' }); const { key } = book()[P.ama.uid]; const go = (k, method = 'GET') => worker.fetch(new Request(`https://b.example/stop-email?k=${k}`, { method }), s.env);
  assert.match(await (await go(key)).text(), /<form method="post">/); assert.ok(!book()[P.ama.uid].off);
  assert.match(await (await go(key, 'POST')).text(), /are stopped/); assert.equal(book()[P.ama.uid].off, true);
  assert.match(await (await go('0'.repeat(32), 'POST')).text(), /no longer in use/); assert.match(await (await go('<script>', 'POST')).text(), /no longer in use/);
});

test('nothing is queued before the sending service is connected, and a deleted account is forgotten', async () => {
  await fresh(false); assert.deepEqual(await mail(s.env, P.ama, { do: 'see' }), { ready: false }); await run(T('04T04:30'), T('04T04:34')); assert.equal(calls.length, 0); assert.deepEqual(s.book().mail, []);
  await fresh(); await mail(s.env, P.ama, { do: 'see' }); await forgetAltar(s.env, P.ama.uid); assert.equal(book()[P.ama.uid], undefined);
  await assert.rejects(mail(s.env, P.ama, { do: 'test' }), /Only administrators/); assert.equal((await mail(s.env, P.boss, { do: 'test' })).sent, true); assert.deepEqual(sentTo(), ['bossuid@example.org']);
});
