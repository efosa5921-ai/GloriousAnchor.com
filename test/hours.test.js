import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { altar, allowances, claims, register, tick, keptWatches, keptHours, watches, forgetAltar, BOOK } from '../bridge/altar.js';
import { held } from '../bridge/store.js';
import { partFrom, fitPart } from '../bridge/hours.js';
import { fakeStore } from './fake-store.js';

// Everybody but the leader may take some of the hours of a watch. Watches here are three hours long, from 02:00 GMT.
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
let s; let P; let act; const E = new Date('2027-01-02T00:00:00Z'); const T = (t) => new Date(`2027-01-${t}:00Z`);
async function fresh() {
  held.clear(); s = fakeStore(); globalThis.fetch = s.answer; P = { boss: s.admin(s.person('bossuid1', 'Boss')) };
  for (const n of ['ama', 'kofi', 'esi', 'yaw']) P[n] = s.person(`${n}uid1`, n);
  act = (who, body, now = E) => altar(s.env, P[who], body, now);
  await act('boss', { do: 'settings', length: 3, first: 2, places: 20, most: 5 }); await act('boss', { do: 'open', part: 'altar', on: true });
}
const mine = (v) => v.mine.map((m) => `${m.id}${m.hours ? ` ${m.hours.join('-')}` : ''}`);
const run = async (from, to) => { for (let t = +from; t <= +to; t += 2 * 60e3) await tick(s.env, new Date(t)); };

test('hours are whole, inside the watch, and nothing is kept for all of it', () => {
  assert.deepEqual([partFrom(undefined, 3), partFrom([0, 3], 3), partFrom([1, 2], 3)], [undefined, undefined, [1, 2]]);
  for (const v of [[0, 4], [2, 2], [-1, 1], [0.5, 1], ['0', '1'], [1], 'x', { 0: 0 }]) assert.throws(() => partFrom(v, 3), /choose your hours again/);
  assert.deepEqual([fitPart([1, 2], 3, 6), fitPart([1, 2], 0, 1), fitPart([0, 1], 0, 1), fitPart([1, 2], 1, 2)], [[4, 5], undefined, undefined, [1, 2]]);
});

test('one hour, two or three: chosen for a team, changed in place, and given up', async () => {
  await fresh(); const team = watches('1-14', 'weekdays');
  assert.deepEqual(mine(await act('ama', { do: 'join', slot: '1-14', days: 'weekdays', hours: [1, 2] })), team.map((id) => `${id} 1-2`));
  await assert.rejects(act('ama', { do: 'join', slot: '1-14', days: 'weekdays', hours: [1, 2] }), /already have that time/);
  assert.deepEqual(mine(await act('ama', { do: 'join', slot: '1-14', days: 'weekdays', hours: [0, 2] })), team.map((id) => `${id} 0-2`));
  assert.deepEqual(mine(await act('ama', { do: 'join', slot: '1-14', days: 'weekdays', from: '1-14', fromDays: 'weekdays' })), team, 'back to the whole watch');
  assert.deepEqual(mine(await act('ama', { do: 'join', slot: '1-17', days: 'weekdays', hours: [2, 3], from: '1-14', fromDays: 'weekdays' })), watches('1-17', 'weekdays').map((id) => `${id} 2-3`));
  await assert.rejects(act('ama', { do: 'join', slot: '1-20', days: 'weekdays', hours: [2, 5] }), /hours again/);
  await act('ama', { do: 'leave', slot: '1-17', days: 'weekdays' }); assert.equal(s.book().people[P.ama.uid], undefined);
});

test('the leader sees who comes at which hours, keeps the whole watch, and loses any shorter time there', async () => {
  await fresh(); await act('ama', { do: 'join', slot: '1-14', days: 'weekdays', hours: [1, 2] }); await act('kofi', { do: 'take', slot: '1-14', hours: [0, 1] });
  const v = await act('boss', { do: 'leader', slot: '1-14', days: 'weekdays', uid: P.kofi.uid }); assert.deepEqual(v.slots.find((x) => x.id === '1-14').people.map((p) => p.hours), [[1, 2]]);
  const k = await act('kofi', { do: 'see' }); assert.deepEqual([k.mine, k.leads[0].hours, k.leads[0].people[0].hours], [[], undefined, [1, 2]]);
});

test('waiting for a place keeps the hours that were asked for', async () => {
  await fresh(); await act('boss', { do: 'slot', slot: '1-14', places: 1 }); await act('ama', { do: 'take', slot: '1-14', hours: [0, 1] }); await act('kofi', { do: 'take', slot: '2-14', hours: [0, 2] });
  await act('kofi', { do: 'move', from: '2-14', slot: '1-14', hours: [2, 3] }); await act('ama', { do: 'leave', slot: '1-14' });
  const v = await act('kofi', { do: 'see' }); assert.deepEqual([mine(v), v.news[0].hours], [['1-14 2-3'], [2, 3]]);
});

test('each person is reminded before their own hours, once', async () => {
  await fresh(); await act('boss', { do: 'leader', slot: '1-14', uid: P.boss.uid }); await act('ama', { do: 'take', slot: '1-14' }); await act('kofi', { do: 'take', slot: '1-14', hours: [1, 2] }); await act('esi', { do: 'take', slot: '1-14', hours: [2, 3] }); await act('yaw', { do: 'take', slot: '1-14', hours: [2, 3] });
  await act('yaw', { do: 'away', slot: '1-14', on: true }, T('04T09:00'));
  s.env.RESEND_API_KEY = 'k'; const sent = []; const old = globalThis.fetch; globalThis.fetch = async (u, i) => (String(u).includes('resend') ? Response.json({}) : old(u, i));
  for (let t = +T('04T13:00'); t <= +T('04T17:00'); t += 2 * 60e3) { const was = JSON.stringify(s.book().reminded); await tick(s.env, new Date(t)); if (JSON.stringify(s.book().reminded) !== was) sent.push([new Date(t).toISOString().slice(11, 16), s.book().reminded.slice(11, 16)]); }
  assert.deepEqual(sent, [['13:30', '14:00'], ['14:30', '15:00'], ['15:30', '16:00'], ['16:30', '17:00']]); delete s.env.RESEND_API_KEY;
});
test('the reminder goes to those whose hours begin then, and to nobody else', async () => {
  await fresh(); await act('ama', { do: 'take', slot: '1-14' }); await act('kofi', { do: 'take', slot: '1-14', hours: [1, 2] });
  s.env.RESEND_API_KEY = 'k'; s.env.BRIDGE_URL = 'https://b.example'; for (const n of ['ama', 'kofi']) await (await import('../bridge/altar.js')).mail(s.env, P[n], { do: 'set', on: true, tz: 'Africa/Lagos' });
  const letters = []; const old = globalThis.fetch; globalThis.fetch = async (u, i) => { if (!String(u).includes('resend')) return old(u, i); letters.push(...JSON.parse(i.body).map((m) => [m.to[0].slice(0, 4), m.subject])); return Response.json({ data: [] }); };
  await run(T('04T13:20'), T('04T16:40')); assert.deepEqual(letters, [['amau', 'Your prayer time begins at 3:00 PM'], ['kofi', 'Your prayer time begins at 4:00 PM']]);
});

test('the register looks only at the hours somebody took', async () => {
  await fresh(); await act('ama', { do: 'take', slot: '1-14', hours: [1, 2] }); await act('kofi', { do: 'take', slot: '1-14', hours: [2, 3] }); await act('esi', { do: 'take', slot: '1-14' }); for (const n of ['ama', 'kofi', 'esi']) await register(s.env, P.boss, { do: 'mark', uid: P[n].uid, on: true }, E);
  await act('kofi', { do: 'away', slot: '1-14', on: true }, T('03T15:30')); // 24 hours and a half before their own hour
  s.visit('a', P.ama.uid, '2027-01-04T14:58:00.000Z', '2027-01-04T15:45:00.000Z'); s.visit('e', P.esi.uid, '2027-01-04T15:00:00.000Z', '2027-01-04T16:00:00.000Z');
  await run(T('04T14:00'), T('04T17:20')); const r = await register(s.env, P.boss, { do: 'see', month: '2027-01' }, T('04T18:00')); const of = (n) => { const t = r.people.find((p) => p.name === n).turns[0]; return [t.state, t.len, t.from, t.mins]; };
  assert.deepEqual([of('ama'), of('kofi'), of('esi')], [['present', 1, 1, 45], ['excused', 1, 2, 0], ['absent', 3, undefined, 60]]);
});

test('the prayer clock counts a watch as kept when all its hours are', () => {
  const book = { ...structuredClone(BOOK), length: 3, first: 2, people: { a: { slots: ['1-14', '2-14'], part: { '1-14': [0, 1], '2-14': [0, 1] }, away: {} }, b: { slots: ['1-14'], part: { '1-14': [1, 3] }, away: {} } } };
  assert.deepEqual(keptWatches(book, E), ['1-14']); assert.deepEqual(keptHours(book, E), ['1-14', '1-15', '1-16', '2-14'], 'and every hour that somebody has is shown');
});

test('a longer or shorter watch keeps the same hours of the day', async () => {
  await fresh(); await act('ama', { do: 'take', slot: '1-14', hours: [1, 2] }); await act('kofi', { do: 'take', slot: '1-17', hours: [0, 1] });
  await act('boss', { do: 'settings', length: 6, first: 2, places: 20, most: 5 }); assert.deepEqual([mine(await act('ama', { do: 'see' })), mine(await act('kofi', { do: 'see' }))], [['1-14 1-2'], ['1-14 3-4']]);
  await act('boss', { do: 'settings', length: 6, first: 3, places: 20, most: 5 }); assert.deepEqual(mine(await act('kofi', { do: 'see' })), ['1-15 3-4'], 'when only the start moves, every watch moves with its people');
});

test('invited: a partner takes some hours, for that part of the units; another may take the rest; a leader keeps all', async () => {
  await fresh(); const ask = (who, body) => claims(s.env, P[who], body, E); const role = (title, over) => ask('boss', { do: 'role', title, pray: 3, weekend: 1.5, fixed: 0, ...over });
  await role('Lead', { leads: true }); await role('Partner', { single: true }); await role('Other', { single: true, fixed: 2 }); const { code, roles: [L, A, B] } = await ask('boss', { do: 'link', on: true }); const want = (r, hours) => ({ do: 'ask', code, role: r.id, slot: '1-14', days: 'weekdays', hours, agreed: true });
  const first = await ask('ama', want(A, [0, 1])); assert.deepEqual(first.mine.hours, [0, 1]);
  const time = (await ask('kofi', { do: 'see', code })).times.find((x) => x.slot === '1-14'); assert.deepEqual([time.closed, time.left], [[], { [A.id]: [1, 2], [B.id]: [1, 2] }]);
  await assert.rejects(ask('kofi', want(B, [0, 2])), /already asked/); await assert.rejects(ask('kofi', want(B)), /already asked/); await ask('kofi', want(B, [1, 3])); await ask('esi', want(L, [0, 1]));
  const list = (await ask('boss', { do: 'list' })).waiting; assert.deepEqual(list.map((p) => [p.name, p.hours, p.pray, p.fixed]), [['ama', [0, 1], 1, 0], ['kofi', [1, 3], 2, 2], ['esi', undefined, 3, 0]]);
  for (const p of list) await ask('boss', { do: 'confirm', uid: p.uid, at: p.at });
  assert.deepEqual((await allowances(s.env, P.boss, {}, E)).rows.map((x) => [x.name, x.pray, x.fixed]), [['ama', 1, 0], ['esi', 3, 0], ['kofi', 2, 2]]);
  assert.deepEqual([s.book().people[P.ama.uid].part['3-14'], s.book().people[P.esi.uid]?.part], [[0, 1], undefined]);
  assert.deepEqual((await ask('yaw', { do: 'see', code })).times.find((x) => x.slot === '1-14').closed, roles3(L, A, B));
  await assert.rejects(act('ama', { do: 'join', slot: '1-14', days: 'weekdays' }), /given by an administrator/);
});
const roles3 = (...r) => r.map((x) => x.id);

test('a shorter watch: everybody keeps the hour they begin at, leaders too, and is told only when something changed', async () => {
  await fresh(); await act('boss', { do: 'leader', slot: '1-14', uid: P.boss.uid }); await act('ama', { do: 'take', slot: '1-14', hours: [0, 1] }); await act('kofi', { do: 'take', slot: '1-14', hours: [1, 2] }); await act('esi', { do: 'take', slot: '1-14', hours: [2, 3] });
  await act('boss', { do: 'settings', length: 1, first: 0, places: 20, most: 5 }); assert.deepEqual([...await Promise.all(['ama', 'kofi', 'esi'].map(async (n) => mine(await act(n, { do: 'see' }))))], [['1-14'], ['1-15'], ['1-16']]);
  const boss = await act('boss', { do: 'see' }); assert.deepEqual([boss.leads.map((l) => l.id), boss.news.at(-1).kind, (await act('ama', { do: 'see' })).news], [['1-14'], 'shifted', []]);
});
test('a longer watch never makes somebody take all of it who took a part', async () => {
  await fresh(); await act('ama', { do: 'take', slot: '1-14', hours: [0, 1] }); await act('ama', { do: 'take', slot: '1-17', hours: [0, 1] }); await act('kofi', { do: 'take', slot: '1-14', hours: [0, 1] });
  await act('boss', { do: 'settings', length: 6, first: 3, places: 20, most: 5 }); assert.deepEqual([mine(await act('kofi', { do: 'see' })), mine(await act('ama', { do: 'see' }))], [['1-09 5-6'], ['1-09 5-6', '1-15 2-3']]);
});

// Money: made-up units. February 2027 has twenty weekdays and eight days of weekends.
const F = (d, t) => new Date(`2027-02-${String(d).padStart(2, '0')}T${t}:00Z`); const feb = (from, to, weekend = false) => Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((d) => [0, 6].includes(F(d, '12:00').getUTCDay()) === weekend);
const pay = (body, now) => allowances(s.env, P.boss, body, now); const near = (a, b, why) => assert.ok(Math.abs(a - b) < 0.011, `${why || ''} ${a} is not ${b}`);
const came = async (d, from, to, length = 3) => { await tick(s.env, F(d, '14:02')); s.visit(`v${d}`, P.ama.uid, F(d, from).toISOString(), F(d, to).toISOString()); for (const m of [14, 16, 18]) await tick(s.env, F(d, `${14 + length}:${m}`)); };
async function invited() {
  await fresh(); await pay({ do: 'settings', unit: 100, currency: 'USD', rate: 1, late: 100, excused: 0 }, E); await claims(s.env, P.boss, { do: 'role', title: 'Partner', pray: 3, weekend: 1.5, fixed: 0, single: true }, E); const { code, roles: [r] } = await claims(s.env, P.boss, { do: 'link', on: true }, E);
  return async (hours, now, days = 'weekdays') => { if (s.book().people[P.ama.uid]) await claims(s.env, P.boss, { do: 'again', uid: P.ama.uid }, now); await claims(s.env, P.ama, { do: 'ask', code, role: r.id, slot: days === 'weekend' ? '6-14' : '1-14', days, hours, agreed: true }, now); const x = (await claims(s.env, P.boss, { do: 'list' }, now)).waiting[0]; await claims(s.env, P.boss, { do: 'confirm', uid: x.uid, at: x.at }, now); };
}
const ama = async (half, now = F(28, '23:59')) => (await pay({ month: '2027-02', half }, now)).rows.find((x) => x.name === 'ama');

test('prayer times kept before the hours were changed are worth what was agreed then', async () => {
  const go = await invited(); await go(undefined, E); for (const d of feb(1, 10)) await came(d, '14:00', '17:00'); await go([0, 1], F(10, '20:00')); for (const d of feb(11, 28)) await came(d, '14:00', '15:00');
  near((await ama(1)).units, (8 * 3 + 3) / 20); await pay({ do: 'approve', month: '2027-02', half: 1 }, F(16, '09:00')); near((await ama(2)).units, 9 / 20); assert.equal((await ama(2)).settled, 0);
});
test('from weekdays to the weekend in one month: each by its own full month', async () => {
  const go = await invited(); await go(undefined, E); for (const d of feb(1, 10)) await came(d, '14:00', '17:00'); await go(undefined, F(10, '20:00'), 'weekend'); for (const d of feb(11, 28, true)) await came(d, '14:00', '17:00');
  near((await ama(1)).units + (await ama(2)).units, (8 / 20) * 3 + (6 / 8) * 1.5);
});
test('one hour stays one hour when the watches become longer or shorter', async () => {
  for (const length of [1, 6]) { const go = await invited(); await go([0, 1], E); await act('boss', { do: 'settings', length, first: 2 % length, places: 20, most: 5 }, new Date('2027-01-31T12:30:00Z')); for (const d of feb(1, 15)) await came(d, '14:00', '15:00', length); near((await ama(1)).units, 11 / 20, `length ${length}:`); }
});
test('units typed by hand: saving them again changes nothing, and mixed hours never come to more than the month', async () => {
  await fresh(); await pay({ do: 'settings', unit: 100, currency: 'USD', rate: 1, late: 100, excused: 0 }, E); await register(s.env, P.boss, { do: 'mark', uid: P.ama.uid, on: true }, E); await pay({ do: 'person', uid: P.ama.uid, pray: 3, fixed: 0, group: 'weekdays' }, E); await act('ama', { do: 'join', slot: '1-14', days: 'weekdays', hours: [0, 1] });
  for (const d of feb(1, 15)) await came(d, '14:00', '15:00'); const was = (await ama(1)).units; await pay({ do: 'person', uid: P.ama.uid, pray: 3, fixed: 1, group: 'weekdays' }, F(16, '09:00')); near((await ama(1)).units, was + 0.5);
  await fresh(); await pay({ do: 'settings', unit: 100, currency: 'USD', rate: 1, late: 100, excused: 0 }, E); await act('ama', { do: 'join', slot: '1-14', days: 'weekdays' }); await act('ama', { do: 'join', slot: '1-14', hours: [0, 1] }); await register(s.env, P.boss, { do: 'mark', uid: P.ama.uid, on: true }, E); await pay({ do: 'person', uid: P.ama.uid, pray: 3, fixed: 0, group: 'weekdays' }, E);
  for (const d of feb(1, 28)) await came(d, '14:00', '17:00'); near((await ama(1)).units + (await ama(2)).units, 3);
});
test('what is always given begins when somebody begins, and a first payment for nobody holds nothing up', async () => {
  const go = await invited(); await go(undefined, F(18, '10:00')); await pay({ do: 'person', uid: P.ama.uid, pray: 3, fixed: 2, group: 'weekdays' }, F(18, '11:00'));
  const now = new Date('2027-03-01T09:00:00Z'); const jan = await pay({ month: '2027-01', half: 2 }, now); assert.deepEqual([jan.rows, jan.halves], [[], ['none', 'none']]); await assert.rejects(pay({ do: 'approve', month: '2027-01', half: 2 }, now), /nothing to approve/);
  const feb2 = await pay({ do: 'approve', month: '2027-02', half: 2 }, now); assert.ok(feb2.approved); assert.deepEqual([feb2.halves, feb2.rows[0].units], [['none', 'approved'], 1]);
});
test('somebody forgotten in the first payment is given both halves of what is always given', async () => {
  await fresh(); await pay({ do: 'settings', unit: 100, currency: 'USD', rate: 1, late: 100, excused: 0 }, E); for (const n of ['ama', 'kofi']) await register(s.env, P.boss, { do: 'mark', uid: P[n].uid, on: true }, E); await pay({ do: 'person', uid: P.kofi.uid, pray: 0, fixed: 1, group: 'weekdays' }, E);
  await pay({ do: 'approve', month: '2027-02', half: 1 }, F(16, '09:00')); await pay({ do: 'person', uid: P.ama.uid, pray: 0, fixed: 2, group: 'weekdays' }, F(17, '09:00')); assert.equal((await ama(2)).units, 2);
});

test('changed, confirmed or excused while the watch is on, before their own hour: the register goes by how it stands', async () => {
  const seen = async () => (await register(s.env, P.boss, { do: 'see', month: '2027-02' }, F(1, '18:00'))).people[0].turns.map((t) => [t.state, t.len, t.from]);
  let go = await invited(); await go(undefined, E); await tick(s.env, F(1, '14:02')); await go([2, 3], F(1, '14:40')); s.visit('a', P.ama.uid, F(1, '16:00').toISOString(), F(1, '17:00').toISOString()); await run(F(1, '17:14'), F(1, '17:18')); assert.deepEqual(await seen(), [['present', 1, 2]]);
  go = await invited(); await tick(s.env, F(1, '14:02')); await go([2, 3], F(1, '14:40')); s.visit('a', P.ama.uid, F(1, '16:00').toISOString(), F(1, '17:00').toISOString()); await run(F(1, '17:14'), F(1, '17:18')); assert.deepEqual(await seen(), [['present', 1, 2]], 'their first prayer time counts');
  go = await invited(); await register(s.env, P.boss, { do: 'rules', late: 5, stay: 50, notice: 1 }, E); await go([2, 3], E); await tick(s.env, F(1, '14:02')); await act('ama', { do: 'away', slot: '1-14', on: true }, F(1, '14:20')); await run(F(1, '17:14'), F(1, '17:18')); assert.deepEqual(await seen(), [['excused', 1, 2]]);
  go = await invited(); await go([0, 1], E); await tick(s.env, F(1, '14:02')); s.visit('a', P.ama.uid, F(1, '14:00').toISOString(), F(1, '15:00').toISOString()); await go([2, 3], F(1, '15:10')); await run(F(1, '17:14'), F(1, '17:18')); assert.deepEqual(await seen(), [['present', 1, undefined]], 'somebody who has had their prayer time is not expected twice');
});

test('a leader is told of a new prayer partner, and sees who in the group that is', async () => {
  const go = await invited(); await act('boss', { do: 'leader', slot: '1-14', days: 'weekdays', uid: P.kofi.uid }); await act('kofi', { do: 'seen' }); await act('esi', { do: 'join', slot: '1-14', days: 'weekdays' }); await go([0, 1], E);
  const v = await act('kofi', { do: 'see' }); assert.deepEqual(v.leads[0].people.map((p) => [p.name, p.partner]), [['ama', true], ['esi', undefined]]); assert.deepEqual(v.news, [{ kind: 'partner', name: 'ama', slot: '1-14', days: 'weekdays', hours: [0, 1] }]);
  assert.ok(s.book().out.some((o) => o.kind === 'partner' && o.to[0] === P.kofi.uid)); assert.ok(!JSON.stringify(await act('esi', { do: 'see' })).includes('ama'), 'other members are told nothing');
  await claims(s.env, P.boss, { do: 'again', uid: P.ama.uid }, E); assert.equal((await act('kofi', { do: 'see' })).leads[0].people[0].partner, true, 'still the partner until the new choice is confirmed');
  await forgetAltar(s.env, P.ama.uid); assert.ok(!JSON.stringify(s.book()).includes('ama"')); assert.deepEqual((await act('kofi', { do: 'see' })).news, []);
});
