import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { altar, allowances, claims, register, forgetAltar } from '../bridge/altar.js';
import { held } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

// The roles and units here are made up.
const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
const now = new Date('2027-01-04T10:00:00Z'); let s; let P; let code; let role;
const go = (who, body) => claims(s.env, P[who], body, now);
const ask = (who, r, slot = '1-14', days = 'weekdays', over = {}) => go(who, { do: 'ask', code, role: role[r], slot, days, agreed: true, ...over });
const no = (promise, pattern, status = 409) => assert.rejects(promise, (e) => e.status === status && pattern.test(e.message));
const confirm = async (who) => go('boss', { do: 'confirm', uid: P[who].uid, at: (await go('boss', { do: 'list' })).waiting.find((w) => w.uid === P[who].uid)?.at });
async function fresh() {
  held.clear(); s = fakeStore(); globalThis.fetch = s.answer;
  P = { boss: s.admin(s.person('bossuid', 'Boss')) }; for (const n of ['ama', 'kofi', 'esi', 'yaw']) P[n] = s.person(`${n}uid1`, n);
  await altar(s.env, P.boss, { do: 'settings', length: 3, first: 2, places: 20, most: 5 }, now);
  await go('boss', { do: 'role', title: 'Captain', pray: 10, weekend: 5, fixed: 3, leads: true }); await go('boss', { do: 'role', title: 'Mate', pray: 8, weekend: 4, fixed: 0, single: true });
  const r = await go('boss', { do: 'role', title: 'Cook', pray: 2, weekend: 1, fixed: 2 }); role = Object.fromEntries(r.roles.map((x) => [x.title, x.id]));
  code = (await go('boss', { do: 'link', on: true })).code;
}

test('without the link nothing is shown, and nobody can ask or confirm for themselves', async () => {
  await fresh();
  assert.deepEqual(await go('ama', { do: 'see' }), { invited: false, mine: undefined, length: 3 }); assert.equal((await go('ama', { do: 'see', code: 'x' })).roles, undefined);
  await no(ask('ama', 'Mate', '1-14', 'weekdays', { code: 'x' }), /no longer open/); await no(ask('ama', 'Mate', '1-14', 'weekdays', { agreed: false }), /tick the box/);
  for (const body of [{ do: 'list' }, { do: 'confirm', uid: P.ama.uid }, { do: 'role', title: 'x' }, { do: 'link', on: true }]) await no(go('ama', body), /administrators/, 403);
  const v = await go('ama', { do: 'see', code }); assert.equal(v.times.length, 16); assert.deepEqual(v.roles.map((r) => r.title), ['Captain', 'Mate', 'Cook']);
  assert.ok(!/pray|fixed|weekend":/.test(JSON.stringify(v.roles)), 'the units are not told');
  const old = code; await go('boss', { do: 'link', on: false }); assert.equal((await go('ama', { do: 'see', code: old })).invited, false); assert.equal((await go('ama', { do: 'see', code: '' })).invited, false);
});

test('asking changes nothing; confirming puts them on the watch, the register and among those with units', async () => {
  await fresh(); await ask('ama', 'Captain'); await ask('kofi', 'Mate');
  assert.deepEqual((await altar(s.env, P.boss, { do: 'see' }, now)).slots.filter((x) => x.leader || x.n), []); assert.deepEqual((await register(s.env, P.boss, {}, now)).marked, []);
  assert.equal((await altar(s.env, P.ama, { do: 'see' }, now)).slots, undefined);
  await confirm('ama'); const l = await confirm('kofi'); assert.deepEqual([l.waiting.length, l.confirmed.map((c) => c.title)], [0, ['Captain', 'Mate']]);
  const a = await altar(s.env, P.ama, { do: 'see' }, now); assert.deepEqual(a.leads.map((x) => x.id), ['1-14', '2-14', '3-14', '4-14', '5-14']); assert.equal(a.leads[0].people[0].name, 'kofi'); assert.equal(a.news[0].kind, 'leader');
  const k = await altar(s.env, P.kofi, { do: 'see' }, now); assert.equal(k.mine.length, 5); assert.equal(k.joining, false); assert.equal(k.news[0].kind, 'placed');
  await no(altar(s.env, P.kofi, { do: 'leave', slot: '1-14', days: 'weekdays' }, now), /not open yet/);
  const r = await allowances(s.env, P.boss, {}, now); assert.deepEqual(r.rows.map((x) => [x.name, x.pray, x.fixed, x.group]), [['ama', 10, 3, 'weekdays'], ['kofi', 8, 0, 'weekdays']]); assert.equal(r.marked.length, 2);
  assert.equal((await go('ama', { do: 'see', code })).mine.state, 'confirmed'); await no(ask('ama', 'Captain', '1-17'), /already confirmed/);
});

test('one leader and one of a paired role at each time; others may join them; the weekend has its own units', async () => {
  await fresh(); await ask('ama', 'Captain'); await no(ask('kofi', 'Captain'), /already asked/); await confirm('ama'); await no(ask('kofi', 'Captain'), /leads that time/);
  await ask('kofi', 'Mate'); await no(ask('esi', 'Mate'), /already asked/); await confirm('kofi'); await no(ask('esi', 'Mate'), /already serves/);
  const t = (await go('esi', { do: 'see', code })).times.find((x) => x.slot === '1-14'); assert.deepEqual(t.closed.sort(), [role.Captain, role.Mate].sort());
  await ask('esi', 'Cook'); await ask('yaw', 'Cook', '6-14', 'weekend'); await confirm('esi'); await confirm('yaw');
  assert.deepEqual((await allowances(s.env, P.boss, {}, now)).rows.filter((x) => ['esi', 'yaw'].includes(x.name)).map((x) => [x.pray, x.fixed, x.group]), [[2, 2, 'weekdays'], [1, 2, 'weekend']]);
  await no(ask('boss', 'Cook', '1-14', 'daily'), /timetable has changed/); await no(ask('boss', 'Cook', '1-14', 'weekend'), /timetable has changed/);
});

test('different roles that take the partner\'s place share one place at each time', async () => {
  await fresh(); const r = await go('boss', { do: 'role', title: 'Purser', pray: 2, weekend: 1, fixed: 2, single: true, only: true }); role.Purser = r.roles.find((x) => x.title === 'Purser').id;
  await ask('ama', 'Captain'); await confirm('ama'); await ask('kofi', 'Mate'); await no(ask('esi', 'Purser'), /already asked/); await confirm('kofi'); await no(ask('esi', 'Purser'), /already serves/);
  await ask('esi', 'Purser', '1-17'); await confirm('esi'); await no(ask('yaw', 'Mate', '1-17'), /already serves/); await ask('yaw', 'Captain', '1-17'); await confirm('yaw'); // its leader may still come
});

test('one watch only: what they had before is given up, and an administrator confirms exactly what they saw', async () => {
  await fresh(); await altar(s.env, P.boss, { do: 'leader', slot: '1-02', days: 'weekdays', uid: P.ama.uid }, now);
  await ask('ama', 'Mate'); const seen = (await go('boss', { do: 'list' })).waiting[0]; assert.deepEqual(seen.gives, ['1-02', '2-02', '3-02', '4-02', '5-02']);
  await no(go('boss', { do: 'confirm', uid: P.ama.uid, at: 'earlier' }), /has changed/);
  await confirm('ama'); const v = await altar(s.env, P.ama, { do: 'see' }, now); assert.deepEqual([v.leads.length, v.mine.length], [0, 5]);
  await ask('kofi', 'Cook'); await altar(s.env, P.boss, { do: 'settings', length: 3, first: 1, places: 20, most: 5 }, now);
  assert.match((await go('boss', { do: 'list' })).waiting[0].problem, /timetable has changed/); await no(confirm('kofi'), /timetable has changed/);
});

test('refused, taken back, asked again, and forgotten with the account', async () => {
  await fresh(); await ask('ama', 'Cook'); await go('boss', { do: 'refuse', uid: P.ama.uid }); assert.equal((await go('ama', { do: 'see' })).mine.state, 'refused'); await no(confirm('ama'), /has changed/);
  await ask('ama', 'Cook'); await go('ama', { do: 'withdraw' }); assert.equal((await go('ama', { do: 'see', code })).mine, undefined);
  await ask('ama', 'Cook'); await confirm('ama'); await go('ama', { do: 'withdraw' }); assert.equal((await go('boss', { do: 'list' })).confirmed.length, 1);
  await go('boss', { do: 'again', uid: P.ama.uid }); await ask('ama', 'Captain'); assert.equal((await confirm('ama')).confirmed[0].title, 'Captain');
  await forgetAltar(s.env, P.ama.uid); const l = await go('boss', { do: 'list' }); assert.deepEqual([l.waiting, l.confirmed], [[], []]);
});

test('somebody confirmed keeps their one watch when the altar is open, and those who only pray choose freely', async () => {
  await fresh(); await ask('ama', 'Mate'); await confirm('ama'); await altar(s.env, P.boss, { do: 'open', part: 'altar', on: true }, now);
  const act = (who, body) => altar(s.env, P[who], body, now);
  for (const body of [{ do: 'take', slot: '6-05' }, { do: 'join', slot: '6-05', days: 'weekend' }, { do: 'wait', slot: '6-05' }, { do: 'move', from: '1-14', slot: '1-05' }, { do: 'leave', slot: '1-14', days: 'weekdays' }]) await no(act('ama', body), /one watch/);
  const v = await act('ama', { do: 'away', slot: '2-14', on: true }); assert.equal(v.settled, true); assert.equal(v.mine.length, 5);
  assert.equal((await act('kofi', { do: 'take', slot: '6-05' })).settled, undefined); assert.equal((await act('kofi', { do: 'take', slot: '0-05' })).mine.length, 2);
  await register(s.env, P.boss, { do: 'mark', uid: P.esi.uid, on: true }, now); assert.equal((await act('esi', { do: 'join', slot: '6-05', days: 'weekend' })).mine.length, 2); await no(act('esi', { do: 'take', slot: '1-05' }), /one watch/);
});

test('a role for one person in the organization goes to nobody else, at any time, once it is confirmed', async () => {
  await fresh(); const r = await go('boss', { do: 'role', title: 'Head', pray: 4, leads: true, only: true }); role.Head = r.roles.find((x) => x.title === 'Head').id;
  await ask('kofi', 'Head', '1-17'); await ask('ama', 'Head'); // a mistaken request does not keep the right person out
  assert.deepEqual((await go('boss', { do: 'list' })).waiting.map((w) => [w.only, w.rivals]), [[true, 1], [true, 1]]);
  await confirm('ama'); assert.match((await go('boss', { do: 'list' })).waiting[0].problem, /one person/); await no(confirm('kofi'), /one person/);
  await no(ask('esi', 'Head', '6-02', 'weekend'), /one person/); assert.equal((await go('esi', { do: 'see', code })).roles.find((x) => x.title === 'Head').taken, true);
  assert.equal((await go('ama', { do: 'see', code })).roles.find((x) => x.title === 'Head').taken, undefined);
  await go('boss', { do: 'again', uid: P.ama.uid }); await no(ask('esi', 'Head', '6-02', 'weekend'), /one person/); // still theirs until the new choice
  await go('boss', { do: 'role', id: role.Head, title: 'Head', pray: 5, leads: true }); assert.equal((await go('boss', { do: 'list' })).roles.find((x) => x.id === role.Head).only, true, 'an older page does not take it off');
  await altar(s.env, P.boss, { do: 'leader', slot: '1-14', days: 'weekdays' }, now); await ask('esi', 'Head', '6-02', 'weekend'); await confirm('esi'); // taken off the watch: somebody else may have it
});

test('the page can read an invitation made for a role and for some days', async () => {
  await fresh();
  const page = readFileSync(new URL('../src/members/claims.js', import.meta.url), 'utf8'); const form = new RegExp(page.match(/const m = \/(.+?)\/\.exec\(location\.hash\)/)[1]);
  const read = (hash) => form.exec(hash)?.slice(1).map((x) => x || '');
  assert.deepEqual(read(`#serve=${code}`), [code, '', '']); assert.deepEqual(read(`#serve=${code}-weekend`), [code, '', 'weekend']);
  for (const id of Object.values(role)) assert.deepEqual(read(`#serve=${code}-${id}-weekdays`), [code, id, 'weekdays']);
  assert.equal(read(`#serve=${code}-<b>`), undefined);
});
