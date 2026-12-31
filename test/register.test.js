import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { altar, register, tick, forgetAltar } from '../bridge/altar.js';
import { judge, presence } from '../bridge/register.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// Monday 4 January 2027, the watch from 03:00 to 06:00 GMT.
const T = (t, day = '04') => new Date(`2027-01-${day}T${t}:00.000Z`); const iso = (t, day) => T(t, day).toISOString();
let s; let P; const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
async function fresh() {
  held.clear(); s = fakeStore(); globalThis.fetch = s.answer;
  P = { boss: s.admin(s.person('bossuid', 'Boss')) }; for (const n of ['ama', 'kofi', 'esi', 'yaw', 'guest']) P[n] = s.person(`${n}uid1`, n);
  const early = T('00:00', '01');
  await altar(s.env, P.boss, { do: 'open', part: 'altar', on: true }, early);
  for (const n of ['ama', 'kofi', 'esi', 'yaw', 'guest']) await altar(s.env, P[n], { do: 'take', slot: '1-03' }, early);
  await altar(s.env, P.boss, { do: 'leader', slot: '1-03', uid: P.boss.uid }, early);
  for (const n of ['boss', 'ama', 'kofi', 'esi', 'yaw']) await register(s.env, P.boss, { do: 'mark', uid: P[n].uid, on: true }, early);
}
const see = (body = {}) => register(s.env, P.boss, { month: '2027-01', ...body }, T('07:00'));
const states = (r) => Object.fromEntries(r.people.map((p) => [p.name, p.turns.map((t) => t.state).join()]));
/** Every run of the clock, as Cloudflare makes them. */
async function run(from, to) { for (let t = +from; t <= +to; t += 2 * 60e3) await tick(s.env, new Date(t)); }

test('each marked person is present, late, absent or excused, and those who only come to pray are not on it', async () => {
  await fresh();
  await altar(s.env, P.esi, { do: 'away', slot: '1-03', on: true }, T('02:00', '03')); // 25 hours before
  await altar(s.env, P.boss, { do: 'away', slot: '1-03', on: true }, T('01:00')); // the leader, two hours before: too late to be excused
  s.visit('a', P.ama.uid, iso('02:50'), iso('06:20')); s.visit('k1', P.kofi.uid, iso('03:20'), iso('04:30')); s.visit('k2', P.kofi.uid, iso('04:40'), iso('06:00')); s.visit('g', P.guest.uid, iso('05:50'), iso('06:00'));
  await run(T('02:01'), T('06:15'));
  const r = await see();
  assert.deepEqual(states(r), { ama: 'present', Boss: 'absent', esi: 'excused', kofi: 'late', yaw: 'absent' });
  const kofi = r.people.find((p) => p.name === 'kofi').turns[0]; assert.deepEqual([kofi.in, kofi.mins, kofi.out], [20, 150, 180]);
  assert.equal(r.people.find((p) => p.name === 'Boss').turns[0].told, 120); assert.deepEqual(s.book().closing, []);
  assert.deepEqual((await see({ month: '2026-12' })).people, []);
});

test('changing a watch once it has begun, or being marked later, does not change who was expected', async () => {
  await fresh(); await run(T('02:41'), T('03:03'));
  await altar(s.env, P.boss, { do: 'drop', slot: '1-03', uid: P.yaw.uid }, T('03:10')); await register(s.env, P.boss, { do: 'mark', uid: P.guest.uid, on: true }, T('03:10'));
  await altar(s.env, P.ama, { do: 'away', slot: '1-03', on: true }, T('03:10'));
  await run(T('06:11'), T('06:15'));
  assert.deepEqual(states(await see()), { ama: 'absent', Boss: 'absent', esi: 'absent', kofi: 'absent', yaw: 'absent' });
});

test('the rules can change, an administrator can put one entry right, and a whole watch can be left out', async () => {
  await fresh(); s.visit('k', P.kofi.uid, iso('03:20'), iso('06:00')); await run(T('02:41'), T('06:15'));
  assert.equal(states(await see({ do: 'rules', late: 30, stay: 50, notice: 24 })).kofi, 'present');
  await assert.rejects(see({ do: 'rules', late: '', stay: 50, notice: 24 }), /number from 0 to 60/);
  let r = await see({ do: 'fix', at: iso('03:00'), uid: P.yaw.uid, as: 'present' }); assert.equal(states(r).yaw, 'present'); assert.ok(r.people.find((p) => p.name === 'yaw').turns[0].fixed);
  r = await see({ do: 'fix', at: iso('03:00'), uid: P.yaw.uid, as: 'skip' }); assert.ok(Object.values(states(r)).every((x) => x === 'skip'));
  assert.equal(states(await see({ do: 'fix', at: iso('03:00'), uid: P.yaw.uid, as: '' })).yaw, 'absent');
  await assert.rejects(see({ do: 'fix', at: iso('09:00'), uid: P.yaw.uid, as: 'late' }), /no longer there/);
});

test('a watch that runs past midnight is kept as one, with those who came in after midnight', async () => {
  await fresh(); await altar(s.env, P.boss, { do: 'settings', length: 3, first: 2, places: 20, most: 5 }, T('00:00', '02'));
  for (const n of ['ama', 'kofi', 'yaw']) { // somebody on the register cannot take a second watch, so they take it first
    await register(s.env, P.boss, { do: 'mark', uid: P[n].uid, on: false }, T('00:10', '02')); await altar(s.env, P[n], { do: 'take', slot: '1-23' }, T('00:10', '02')); await register(s.env, P.boss, { do: 'mark', uid: P[n].uid, on: true }, T('00:10', '02'));
  }
  await altar(s.env, P.boss, { do: 'leader', slot: '1-23', uid: P.boss.uid }, T('00:10', '02'));
  s.visit('b', P.boss.uid, iso('22:58'), iso('02:00', '05')); s.visit('a', P.ama.uid, iso('23:00'), iso('01:30', '05')); s.visit('k', P.kofi.uid, iso('00:10', '05'), iso('02:00', '05'));
  await run(T('22:31'), T('02:15', '05'));
  const r = await see(); const last = (n) => r.people.find((p) => p.name === n).turns.find((t) => t.at === iso('23:00'));
  assert.deepEqual(['Boss', 'ama', 'kofi', 'yaw'].map((n) => last(n).state), ['present', 'present', 'late', 'absent']);
  assert.deepEqual([last('kofi').in, last('kofi').mins, last('Boss').lead], [70, 110, true]); assert.deepEqual(s.book().closing, []);
});

test('only administrators see it; a deleted account leaves no name; an outage marks nobody', async () => {
  await fresh();
  for (const body of [{}, { do: 'mark', uid: P.ama.uid, on: false }]) await assert.rejects(register(s.env, P.ama, body), (e) => e.status === 403);
  const v = JSON.stringify(await altar(s.env, P.ama, { do: 'see' })); assert.ok(!v.includes('marked') && !v.includes('rules'), 'a member is not told who is on it');
  await run(T('02:41'), T('06:15')); await forgetAltar(s.env, P.ama.uid);
  const r = await see(); assert.ok(r.people.some((p) => p.name === 'Former member') && !JSON.stringify(r).includes('"ama"')); assert.ok(!r.marked.includes(P.ama.uid));
  await fresh(); await run(T('03:41'), T('06:15')); assert.deepEqual((await see()).people, []);
});

test('time in the room is counted once, inside the watch only, and a guess is marked as one', () => {
  const at = (t) => iso(t);
  assert.deepEqual(presence([{ joinAt: at('02:00'), leaveAt: at('04:00') }, { joinAt: at('03:30'), leaveAt: at('05:00') }], T('03:00'), T('06:00'), T('07:00')), { mins: 120, in: 0, out: 120 });
  assert.deepEqual(presence([{ joinAt: at('05:00'), open: true }], T('03:00'), T('06:00'), T('07:00')), { mins: 60, in: 120, out: 180 });
  assert.equal(presence([{ joinAt: at('03:00'), leaveAt: at('06:10'), lost: true }], T('03:00'), T('06:00'), T('07:00')).unsure, true);
  const rules = { late: 5, stay: 50, notice: 24 };
  assert.equal(judge({ mins: 90, in: 5 }, 3, rules), 'present'); assert.equal(judge({ mins: 90, in: 6 }, 3, rules), 'late'); assert.equal(judge({ mins: 89, in: 0 }, 3, rules), 'absent'); assert.equal(judge({ mins: 0, told: 1440 }, 3, rules), 'excused');
});
