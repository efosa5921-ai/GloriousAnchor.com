import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { altar, register, allowances, tick, forgetAltar } from '../bridge/altar.js';
import { full, work } from '../bridge/allowances.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// The amounts here are made up.
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
const set = { unit: 100, rate: 4, late: 75, excused: 0 }; const many = (n, state) => Array.from({ length: n }, () => ({ state }));

test('a full month is counted from the calendar', () => {
  assert.deepEqual(['weekdays', 'weekend', 'daily'].map((g) => full('2027-01', g)), [21, 10, 31]); assert.equal(full('2028-02', 'daily'), 29);
});

test('only prayer times attended are counted, late ones in part, and fixed units always', () => {
  const p = { pray: 4, fixed: 2, group: 'weekdays' }; const month = '2027-01';
  assert.deepEqual([work(p, many(21, 'present'), month, set).units, work(p, [], month, set).units], [6, 2]);
  const r = work(p, [...many(16, 'present'), ...many(2, 'late'), ...many(1, 'absent'), ...many(2, 'excused')], month, set);
  assert.equal(r.units, 5.33); assert.equal(r.amount, Math.round((2 + (4 * 17.5) / 21) * 100)); assert.equal(r.dollars, r.amount / 4);
  assert.equal(work(p, [...many(20, 'present'), ...many(1, 'skip')], month, set).units, 6, 'the room was down once: nobody loses by it');
  assert.equal(work(p, many(30, 'present'), month, set).units, 6, 'never more than the full month');
  assert.equal(work({ ...p, fixed: 0 }, many(10, 'present'), month, set).units, 1.9, 'half the month, about half the units');
});

test('from the Prayer Room to an approved month, which later changes leave alone', async () => {
  held.clear(); const s = fakeStore(); globalThis.fetch = s.answer; const boss = s.admin(s.person('bossuid', 'Boss')); const ama = s.person('amauid1', 'Ama');
  const early = new Date('2027-01-01T00:00:00Z'); const jan = { month: '2027-01' }; const feb = new Date('2027-02-01T00:30:00Z');
  await altar(s.env, boss, { do: 'open', part: 'altar', on: true }, early); await altar(s.env, ama, { do: 'join', slot: '6-03', days: 'weekend' }, early); await register(s.env, boss, { do: 'mark', uid: ama.uid, on: true }, early);
  const go = (body, now = feb, who = boss) => allowances(s.env, who, { ...jan, ...body }, now);
  await assert.rejects(go({}, feb, ama), (e) => e.status === 403);
  await assert.rejects(go({ do: 'approve' }), /value of a unit/); await assert.rejects(go({ do: 'person', uid: ama.uid, pray: 0, fixed: 0, group: 'weekend' }), /some units/);
  await go({ do: 'settings', unit: 100, currency: 'EUR', rate: 4, late: 75, excused: 0 }); await go({ do: 'person', uid: ama.uid, pray: 2, fixed: 1, group: 'weekend' });
  for (const d of ['02', '03', '09', '10']) { // of ten weekend days: four kept, one of them late
    s.visit(d, ama.uid, `2027-01-${d}T03:${d === '09' ? '20' : '01'}:00.000Z`, `2027-01-${d}T06:00:00.000Z`);
    for (const t of ['03:01', '06:13']) await tick(s.env, new Date(`2027-01-${d}T${t}:00Z`));
  }
  await assert.rejects(go({ do: 'approve' }, new Date('2027-01-31T12:00:00Z')), /once it is over/);
  const r = await go({ do: 'approve' }); assert.equal(r.rows[0].amount, Math.round((1 + (2 * 3.75) / 10) * 100)); assert.ok(r.approved);
  await go({ do: 'settings', unit: 999, currency: 'EUR', rate: 9, late: 0, excused: 0 }); assert.equal((await go({})).rows[0].amount, r.rows[0].amount);
  await forgetAltar(s.env, ama.uid); const later = await go({}); assert.ok(later.rows[0].name === 'Former member' && !JSON.stringify(later).includes('Ama'));
  assert.equal((await go({ do: 'unapprove' })).approved, null); assert.deepEqual((await go({})).rows, []);
});
