import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { altar, register, allowances, tick, forgetAltar } from '../bridge/altar.js';
import { full, work } from '../bridge/allowances.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// The amounts here are made up.
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
const set = { unit: 100, rate: 4, late: 75, excused: 0 }; const on = (days, state = 'present') => days.map((d) => ({ at: `2027-01-${String(d).padStart(2, '0')}T14:00:00.000Z`, state }));
const A = [1, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15]; const B = [18, 19, 20, 21, 22, 25, 26, 27, 28, 29]; // the weekdays of January 2027

test('a full month is counted from the calendar', () => {
  assert.deepEqual(['weekdays', 'weekend', 'daily'].map((g) => full('2027-01', g)), [21, 10, 31]); assert.equal(full('2028-02', 'daily'), 29);
  assert.deepEqual([full('2027-01', 'weekdays', 1), full('2027-01', 'weekdays', 2)], [A.length, B.length]);
});

test('only prayer times attended are counted, late ones in part, and what is always given is halved', () => {
  const p = { pray: 4, fixed: 2, group: 'weekdays' }; const pay = (turns, half, given, who = p) => work(who, turns, '2027-01', half, set, given);
  const both = (turns) => pay(turns, 1).amount + pay(turns, 2).amount;
  assert.equal(both(on([...A, ...B])), 600, 'the two payments come to the whole month'); assert.equal(both([]), 200);
  assert.deepEqual([pay(on(A), 1).amount, pay(on(A), 1).times, pay(on([...A, ...B]), 2).amount, pay(on([...A, ...B]), 2).times], [310, 11, 290, 10]);
  const mixed = [...on(A.slice(0, 8)), ...on(A.slice(8, 10), 'late'), ...on(A.slice(10), 'absent'), ...on(B.slice(0, 8)), ...on(B.slice(8), 'excused')];
  assert.equal(pay(mixed, 1).amount, Math.round((1 + (4 * 9.5) / 21) * 100)); assert.equal(pay(mixed, 2).amount, Math.round((1 + (4 * 8) / 21) * 100)); assert.equal(pay(mixed, 1).dollars, pay(mixed, 1).amount / 4);
  assert.equal(pay(on([...A, ...B, 2, 3, 9]), 1).units + pay(on([...A, ...B, 2, 3, 9]), 2).units, 6, 'never more than the full month');
});

test('the second payment settles what changed after the first was approved', () => {
  const p = { pray: 4, fixed: 0, group: 'weekdays' }; const pay = (turns, half, given, who = p) => work(who, turns, '2027-01', half, set, given);
  const first = pay(on(A), 1); const down = [...on(A), ...on(B.slice(1)), ...on(B.slice(0, 1), 'skip')]; // the room was down once, later in the month
  const second = pay(down, 2, { ...p, ...first }); assert.equal(first.amount + second.amount, 400, 'nobody loses by it'); assert.ok(second.settled > 0);
  const wrong = pay([...on(A.slice(1)), ...on(A.slice(0, 1), 'absent')], 1); const put = pay(on([...A, ...B]), 2, { ...p, ...wrong }); assert.equal(wrong.amount + put.amount, 400, 'an absence put right'); assert.equal(put.settled, 0.19);
  assert.equal(pay(on([...A, ...B]), 2, { ...p, ...first }).settled, 0); assert.equal(pay(on(A.slice(0, 2)), 2, { ...p, ...first }).amount, 0, 'never below nothing');
  assert.equal(pay(on([...A, ...B]), 2, { ...p, ...first }, { ...p, pray: 8 }).amount, Math.round((800 * 10) / 21), 'new units are not given backwards');
});

test('from the Prayer Room to two approved payments, which later changes leave alone', async () => {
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
  const mid = new Date('2027-01-16T02:30:00Z'); // 2, 3, 9 and 10 January are in the first payment
  assert.deepEqual([(await go({}, new Date('2027-01-15T23:59:00Z'))).half, (await go({}, mid)).half, (await go({})).half], [1, 2, 2]);
  await assert.rejects(go({ do: 'approve', half: 1 }, new Date('2027-01-15T23:59:00Z')), /once its days are over/); await assert.rejects(go({ do: 'approve', half: 2 }, mid), /once its days are over/); await assert.rejects(go({ do: 'approve', half: 2 }), /1st to the 15th first/);
  assert.deepEqual((await go({ half: 1 }, mid)).halves, ['waiting', 'open']);
  const one = await go({ do: 'approve', half: 1 }, mid); assert.equal(one.rows[0].amount, Math.round((0.5 + (2 * 3.75) / 10) * 100)); assert.deepEqual(one.halves, ['approved', 'open']);
  const r = await go({ do: 'approve', half: 2 }); assert.equal(r.rows[0].amount, 50); assert.ok(r.approved); assert.deepEqual(r.halves, ['approved', 'approved']);
  await assert.rejects(go({ do: 'unapprove', half: 1 }), /take back that approval first/);
  await go({ do: 'settings', unit: 999, currency: 'EUR', rate: 9, late: 0, excused: 0 }); assert.equal((await go({})).rows[0].amount, r.rows[0].amount);
  await forgetAltar(s.env, ama.uid); const later = await go({}); assert.ok(later.rows[0].name === 'Former member' && !JSON.stringify(later).includes('Ama'));
  assert.equal((await go({ do: 'unapprove' })).approved, null); assert.deepEqual((await go({})).rows, []);
});
