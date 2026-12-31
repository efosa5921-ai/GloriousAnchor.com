import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { altar, nextStart, watches } from '../bridge/altar.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// Weekday and weekend teams, and the step in which only pastors see the timetable.
let s; let boss; let ama; let kofi; let john; let paul; const real = globalThis.fetch;
before(() => { held.clear(); });
after(() => { globalThis.fetch = real; });
async function fresh(settings = { length: 3, places: 2, most: 5 }) {
  s = fakeStore(); globalThis.fetch = s.answer;
  boss = s.admin(s.person('bossuid', 'Boss')); ama = s.person('amauid1', 'Ama'); kofi = s.person('kofiuid', 'Kofi');
  john = s.person('johnuid', 'Pastor John', { role: 'Pastor' }); paul = s.person('pauluid', 'Pastor Paul', { role: 'Head of ministry' });
  await act(boss, { do: 'settings', ...settings });
}
const act = (who, body) => altar(s.env, who, body);
const mine = (v) => v.mine.map((m) => m.id);
const no = (promise, pattern) => assert.rejects(promise, (e) => e.status === 409 && pattern.test(e.message));
const open = () => act(boss, { do: 'open', part: 'altar', on: true });

test('one tap takes the same hour from Monday to Friday, or on Saturday and Sunday', async () => {
  await fresh(); await open();
  assert.deepEqual(mine(await act(ama, { do: 'join', slot: '1-03', days: 'weekdays' })), ['1-03', '2-03', '3-03', '4-03', '5-03']);
  assert.deepEqual(mine(await act(kofi, { do: 'join', slot: '6-03', days: 'weekend' })), ['0-03', '6-03']);
  assert.deepEqual(watches('6-21', 'weekend'), ['6-21', '0-21']);
  await no(act(ama, { do: 'join', slot: '1-03', days: 'weekdays' }), /already have/);
});

test('a team is joined whole or not at all', async () => {
  await fresh({ length: 3, places: 1, most: 5 }); await open();
  await act(kofi, { do: 'take', slot: '3-03' });
  await no(act(ama, { do: 'join', slot: '1-03', days: 'weekdays' }), /full on one or more/);
  assert.deepEqual(mine(await act(ama, { do: 'see' })), []);
});

test('nobody passes the most they may hold, and one day already held is completed to the team', async () => {
  await fresh(); await open();
  await act(ama, { do: 'take', slot: '2-06' });
  assert.equal(mine(await act(ama, { do: 'join', slot: '1-06', days: 'weekdays' })).length, 5);
  await no(act(ama, { do: 'join', slot: '6-06', days: 'weekend' }), /this would make 7/);
  assert.equal(mine(await act(ama, { do: 'see' })).length, 5);
});

test('changing from one team to another keeps the old one when the new is full', async () => {
  await fresh({ length: 3, places: 1, most: 5 }); await open();
  await act(ama, { do: 'join', slot: '1-03', days: 'weekdays' }); await act(kofi, { do: 'join', slot: '6-09', days: 'weekend' });
  await no(act(ama, { do: 'join', slot: '6-09', days: 'weekend', from: '1-03', fromDays: 'weekdays' }), /full/);
  assert.equal(mine(await act(ama, { do: 'see' })).length, 5);
  assert.deepEqual(mine(await act(ama, { do: 'join', slot: '6-12', days: 'weekend', from: '1-03', fromDays: 'weekdays' })), ['0-12', '6-12']);
  // Somebody was waiting for one of the days given up in the next change, and gets it.
  await act(kofi, { do: 'wait', slot: '6-12' });
  await act(ama, { do: 'join', slot: '1-00', days: 'weekdays', from: '6-12', fromDays: 'weekend' });
  assert.ok(mine(await act(kofi, { do: 'see' })).includes('6-12'));
  await act(ama, { do: 'leave', slot: '1-00', days: 'weekdays' }); assert.deepEqual(mine(await act(ama, { do: 'see' })), []);
});

test('pastors come first: they see the times and offer, members see nothing, and nobody joins yet', async () => {
  await fresh();
  assert.equal((await act(john, { do: 'see' })).slots, undefined);
  await assert.rejects(act(john, { do: 'open', part: 'leaders', on: true }), (e) => e.status === 403);
  await act(boss, { do: 'open', part: 'leaders', on: true });
  const v = await act(john, { do: 'offer', slot: '1-03', days: 'weekdays', on: true });
  assert.equal(v.slots.filter((x) => x.offered).length, 5); assert.equal(v.joining, false);
  assert.ok(v.slots.every((x) => x.people === undefined && x.offers === undefined), 'who else is there, and who else offered, is for administrators');
  assert.equal((await act(ama, { do: 'see' })).slots, undefined);
  await no(act(ama, { do: 'offer', slot: '1-03', on: true }), /not open/); await no(act(john, { do: 'join', slot: '1-03', days: 'weekdays' }), /not open/);
});

test('an offer for a team is accepted whole, without taking a day somebody else leads', async () => {
  await fresh(); await act(boss, { do: 'open', part: 'leaders', on: true });
  await act(john, { do: 'offer', slot: '1-03', days: 'weekdays', on: true }); await act(paul, { do: 'offer', slot: '3-03', on: true });
  await act(boss, { do: 'leader', slot: '3-03', uid: paul.uid, offered: true });
  const v = await act(boss, { do: 'leader', slot: '1-03', days: 'weekdays', uid: john.uid, offered: true });
  assert.deepEqual(['1-03', '2-03', '3-03', '4-03', '5-03'].map((id) => v.slots.find((x) => x.id === id).leader), ['Pastor John', 'Pastor John', 'Pastor Paul', 'Pastor John', 'Pastor John']);
  await no(act(boss, { do: 'leader', slot: '1-03', days: 'weekdays', uid: john.uid, offered: true }), /no longer there/);
  await act(boss, { do: 'refuse', slot: '1-03', days: 'weekdays', uid: john.uid });
  assert.ok(Object.values(s.book().slots).every((x) => !x.offers?.some((o) => o.uid === john.uid)));
});

test('anyone named to lead sees their own times and group, even before the altar is opened', async () => {
  await fresh();
  await act(boss, { do: 'leader', slot: '6-18', days: 'weekend', uid: ama.uid });
  const v = await act(ama, { do: 'see' });
  assert.deepEqual(v.leads.map((l) => l.id).sort(), ['0-18', '6-18']); assert.deepEqual(v.news, [{ kind: 'leader', slot: '6-18', days: 'weekend' }]); assert.equal(v.joining, false);
  assert.equal((await act(ama, { do: 'seen' })).news.length, 0);
});

test('the watches can start at another hour: each moves with its people, and the last runs past midnight', async () => {
  await fresh(); await open();
  await act(ama, { do: 'join', slot: '1-12', days: 'weekdays' }); await act(boss, { do: 'leader', slot: '1-21', days: 'weekdays', uid: john.uid });
  await no(act(boss, { do: 'settings', length: 3, first: 3, places: 2, most: 5 }), /from the list/);
  const v = await act(boss, { do: 'settings', length: 3, first: 2, places: 2, most: 5 });
  assert.equal(v.slots.length, 56); assert.equal(v.first, 2); assert.deepEqual([...new Set(v.slots.map((x) => x.id.slice(2)))], ['02', '05', '08', '11', '14', '17', '20', '23']);
  assert.deepEqual(mine(await act(ama, { do: 'see' })), ['1-14', '2-14', '3-14', '4-14', '5-14']);
  assert.deepEqual((await act(john, { do: 'see' })).leads.map((l) => l.id), ['1-23', '2-23', '3-23', '4-23', '5-23']);
  await no(act(ama, { do: 'take', slot: '1-12' }), /timetable has changed/);
  assert.equal((await act(boss, { do: 'settings', length: 3, places: 4, most: 5 })).first, 2, 'a page from before the change leaves it alone');
  // Tuesday 01:00 GMT is still Monday's last watch.
  const now = new Date('2027-01-05T01:00:00Z');
  assert.equal(nextStart('1-23', now, 3).toISOString(), '2027-01-04T23:00:00.000Z'); assert.equal(nextStart('1-23', now).toISOString(), '2027-01-11T23:00:00.000Z');
  assert.equal(nextStart('2-02', now, 3).toISOString(), '2027-01-05T02:00:00.000Z');
  assert.deepEqual(mine(await act(boss, { do: 'settings', length: 6, first: 2, places: 2, most: 5 })), []);
  assert.deepEqual(mine(await act(ama, { do: 'see' })), ['1-14', '2-14', '3-14', '4-14', '5-14']);
});

test('a member keeps weekdays or the weekend, not both, and can go over from one to the other', async () => {
  await fresh(); await open();
  await act(ama, { do: 'take', slot: '1-06' }); for (const body of [{ do: 'take', slot: '6-06' }, { do: 'wait', slot: '0-06' }, { do: 'join', slot: '6-06', days: 'weekend' }]) await no(act(ama, body), /different people/);
  await act(ama, { do: 'take', slot: '2-06' }); await no(act(ama, { do: 'move', from: '1-06', slot: '6-06' }), /different people/); assert.deepEqual(mine(await act(ama, { do: 'see' })), ['1-06', '2-06']);
  await act(ama, { do: 'leave', slot: '2-06' }); assert.deepEqual(mine(await act(ama, { do: 'move', from: '1-06', slot: '6-06' })), ['6-06']);
  assert.deepEqual(mine(await act(ama, { do: 'join', slot: '1-09', days: 'weekdays', from: '6-06' })).length, 5);
  await act(boss, { do: 'leader', slot: '6-03', days: 'weekend', uid: john.uid }); await no(act(john, { do: 'take', slot: '1-03' }), /different people/);
});
