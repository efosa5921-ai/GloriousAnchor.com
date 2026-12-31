/* Faults found by going through the bridge from end to end on 31 December 2026: each was seen to happen before it was put right. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { altar, allowances, claims, register, tick } from '../bridge/altar.js';
import worker, { upkeep } from '../bridge/worker.js';
import { held, toFields } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

const real = globalThis.fetch; after(() => { globalThis.fetch = real; });
const T = (x) => new Date(`2027-01-${x}:00.000Z`); const E = T('01T00:10'); // 4 January 2027 is a Monday
let s; let P; let asked = 0; let pushed = 0; let limit = Infinity; let status = 'started';

async function fresh(places = 20) {
  held.clear(); s = fakeStore(); asked = 0; pushed = 0; limit = Infinity; status = 'started';
  Object.assign(s.env, { PUSH_TEST_ORIGIN: 'http://push.test', ZOOM_API: 'http://zoom.test', ZOOM_OAUTH: 'http://zoom.test/oauth', ZOOM_CLIENT_ID: 'c', ZOOM_CLIENT_SECRET: 's', ZOOM_ACCOUNT_ID: 'a', ZOOM_WEBHOOK_SECRET: 'w' });
  globalThis.fetch = async (url, init) => {
    if (++asked > limit) throw new Error('Too many subrequests');
    const u = String(url);
    if (u.startsWith('http://push.test')) { pushed++; return new Response('', { status: 201 }); }
    if (u.startsWith('http://zoom.test/oauth')) return Response.json({ access_token: 'z', expires_in: 3600 });
    if (u.includes('/registrants')) if (u.startsWith('http://zoom.test')) return Response.json({ registrants: [] });
    if (u.startsWith('http://zoom.test')) return Response.json({ id: 9, status, settings: { approval_type: 1 }, occurrences: Array.from({ length: 60 }, (_, i) => ({ start_time: new Date(+T('20T00:00') + i * 864e5).toISOString() })) });
    return s.answer(url, init);
  };
  P = { boss: s.admin(s.person('bossuid', 'Boss')) }; for (const n of ['ama', 'kofi', 'esi', 'yaw']) P[n] = s.person(`${n}uid1`, n);
  s.put('bridge/room', toFields({ meetingId: '9' }));
  await act('boss', { do: 'settings', length: 3, first: 2, places, most: 5 }); await act('boss', { do: 'open', part: 'altar', on: true });
}
const act = (who, body, at = E) => altar(s.env, P[who], body, at);
const mark = (who) => register(s.env, P.boss, { do: 'mark', uid: P[who].uid, on: true }, E);
const run = async (a, b) => { for (let t = +a; t <= +b; t += 120e3) await tick(s.env, new Date(t)); };
const turns = async (who, at) => (await register(s.env, P.boss, { month: '2027-01' }, at)).people.find((p) => p.uid === P[who].uid)?.turns.map((x) => x.state) || [];
const slots = (who) => s.book().people[P[who].uid]?.slots || [];
const zoomSays = (event, object) => { const body = JSON.stringify({ event, payload: { object: { id: '9', ...object } } }); const ts = String(Math.floor(Date.now() / 1000)); return worker.fetch(new Request('https://b/zoom/webhook', { method: 'POST', body, headers: { 'x-zm-request-timestamp': ts, 'x-zm-signature': `v0=${createHmac('sha256', 'w').update(`v0:${ts}:${body}`).digest('hex')}` } }), s.env); };

test('a waiting list never gives a second watch to somebody on the register, nor both weekdays and the weekend', async () => {
  await fresh(1); await act('kofi', { do: 'take', slot: '1-05' }); await act('ama', { do: 'take', slot: '1-02' }); await act('ama', { do: 'wait', slot: '1-05' });
  await mark('ama'); await act('kofi', { do: 'leave', slot: '1-05' }); assert.deepEqual(slots('ama'), ['1-02']);
  await fresh(1); await mark('ama'); await act('kofi', { do: 'take', slot: '1-05' }); await act('esi', { do: 'take', slot: '1-02' }); // on the register, with no watch yet
  await act('ama', { do: 'wait', slot: '1-05' }); await act('ama', { do: 'wait', slot: '1-02' }); await act('kofi', { do: 'leave', slot: '1-05' }); await act('esi', { do: 'leave', slot: '1-02' });
  assert.deepEqual(slots('ama'), ['1-05']);
  await fresh(1); await act('kofi', { do: 'take', slot: '1-02' }); await act('esi', { do: 'take', slot: '6-02' }); await act('ama', { do: 'wait', slot: '1-02' });
  await assert.rejects(act('ama', { do: 'wait', slot: '6-02' }), /different people/);
});

test('a long notice does not keep a watch out of the register, and reminders go first', async () => {
  await fresh(); await act('ama', { do: 'take', slot: '1-05' }); await mark('ama');
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']); const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', k.publicKey)).toString('base64url');
  const all = Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`d${String(i).padStart(5, '0')}`, { uid: i === 699 ? P.ama.uid : `other${i}`, endpoint: `http://push.test/${i}`, p256dh, auth: Buffer.alloc(16, i).toString('base64url'), tz: 'UTC', at: 'x' }]));
  s.put('altar/devices', { json: { stringValue: JSON.stringify({ all }) } });
  await act('boss', { do: 'notice', title: 'Hi', text: 'there', push: true }, T('04T04:20')); await run(T('04T04:22'), T('04T04:28')); await tick(s.env, T('04T04:30'));
  assert.ok(!s.book().out.some((o) => o.kind === 'watch'), 'the reminder has gone while the notice is still going out'); assert.ok(s.book().out.length);
  await run(T('04T04:32'), T('04T08:20')); assert.deepEqual(await turns('ama', T('04T09:00')), ['absent']);
});

test('nobody is told that the room is empty after a watch that was kept', async () => {
  await fresh(); await act('boss', { do: 'leader', slot: '1-05', uid: P.kofi.uid }); s.put('room/state', toFields({ count: 9 })); await run(T('04T05:01'), T('04T07:51'));
  s.put('room/state', toFields({ count: 0 })); await run(T('04T07:53'), T('04T07:59')); assert.ok(!s.book().out.some((o) => o.kind === 'empty'));
});

test('a late "meeting ended" closes only the session it is about', async () => {
  await fresh(); s.put('registrants/r1', toFields({ uid: P.ama.uid, name: 'ama' })); s.visit('old', P.kofi.uid, '2027-01-04T03:00:00.000Z', null, { meetingId: '9', meetingUuid: 'OLD' });
  await zoomSays('meeting.participant_joined', { uuid: 'NEW', participant: { user_id: '5', registrant_id: 'r1', join_time: '2027-01-04T05:01:00Z' } });
  assert.equal((await zoomSays('meeting.ended', { uuid: 'OLD', end_time: '2027-01-04T05:00:30Z' })).status, 200);
  assert.deepEqual(s.all('attendance').map((a) => a.open).sort(), [false, true]); assert.equal(s.all('room')[0].count, 1); assert.equal(s.all('room')[0].open, true);
});

test('a lost "left" message does not make somebody present the next day', async () => {
  await fresh(); for (const slot of ['1-05', '2-05']) await act('ama', { do: 'take', slot }); await mark('ama'); s.visit('v', P.ama.uid, '2027-01-04T05:00:00.000Z', null, { meetingId: '9' });
  await run(T('04T05:01'), T('04T08:15')); await upkeep(s.env, T('04T12:00')); assert.equal(s.all('attendance')[0].open, true, 'not yet');
  await upkeep(s.env, T('04T17:10')); await run(T('05T05:01'), T('05T08:15')); assert.deepEqual(await turns('ama', T('05T09:00')), ['present', 'absent']);
});

test('deleting an account, or ending a full meeting, stays within fifty outside requests', async () => {
  await fresh(); await act('ama', { do: 'take', slot: '1-05' }); for (let i = 0; i < 450; i++) s.visit(`v${i}`, P.ama.uid, '2027-01-04T05:00:00.000Z', '2027-01-04T06:00:00.000Z'); s.visit('other', P.kofi.uid, '2027-01-04T05:00:00.000Z', '2027-01-04T06:00:00.000Z');
  s.put('bridge/room', toFields({ meetingId: '9', hostUid: P.ama.uid, hostName: 'ama' }));
  s.put(`roomLinks/${P.ama.uid}`, toFields({ registrantId: 'r1', meetingId: '9' })); s.put('registrants/r1', toFields({ uid: P.ama.uid }));
  const token = `x.${Buffer.from(JSON.stringify({ user_id: P.ama.uid })).toString('base64url')}.y`; asked = 0; limit = 50;
  const r = await worker.fetch(new Request('https://b/forget', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }), s.env);
  assert.equal(r.status, 200); assert.deepEqual(s.all('attendance').map((a) => a.id), ['other']); assert.equal(s.book().people[P.ama.uid], undefined); assert.equal(s.all('roomLinks').length + s.all('registrants').length, 0);
  assert.ok(!JSON.stringify(s.all('bridge')).includes(P.ama.uid), 'nor is the host remembered');
  limit = Infinity; await fresh(); for (let i = 0; i < 100; i++) s.visit(`v${i}`, `u${i}`, '2027-01-04T05:00:00.000Z', null, { meetingId: '9' }); asked = 0; limit = 50;
  assert.equal((await zoomSays('meeting.ended', { uuid: 'x', end_time: '2027-01-04T08:00:00Z' })).status, 200); assert.ok(s.all('attendance').every((a) => !a.open && a.seconds === 10800));
});

test('changing the hours keeps what people have told us, takes the watch going on out of the month, and never drops a leader', async () => {
  await fresh(); await act('yaw', { do: 'take', slot: '1-05' }); await act('ama', { do: 'take', slot: '1-05' }); await mark('yaw'); await mark('ama');
  await act('yaw', { do: 'away', slot: '1-05', on: true }, T('02T00:00')); await act('boss', { do: 'settings', length: 3, first: 1, places: 20, most: 5 }, T('03T12:00'));
  await run(T('04T04:01'), T('04T07:15')); assert.deepEqual([await turns('yaw', T('04T09:00')), await turns('ama', T('04T09:00'))], [['excused'], ['absent']]);
  await fresh(); await act('ama', { do: 'take', slot: '1-05' }); await mark('ama'); await allowances(s.env, P.boss, { do: 'person', uid: P.ama.uid, pray: 10, fixed: 0, group: 'weekdays' }, E);
  await run(T('04T05:01'), T('04T06:29')); await act('boss', { do: 'settings', length: 3, first: 1, places: 20, most: 5 }, T('04T06:30')); await run(T('04T06:31'), T('04T09:15'));
  assert.deepEqual(await turns('ama', T('04T10:00')), ['skip']); assert.equal((await allowances(s.env, P.boss, { month: '2027-01' }, T('04T10:00'))).rows[0].times, 20);
  await fresh(); await act('boss', { do: 'leader', slot: '1-02', uid: P.ama.uid }); await act('boss', { do: 'leader', slot: '1-05', uid: P.kofi.uid });
  await assert.rejects(act('boss', { do: 'settings', length: 6, first: 2, places: 20, most: 5 }), /different leaders/); assert.equal(s.book().length, 3);
});

test('somebody asked to choose again keeps their place until then, and old units go with the old role', async () => {
  await fresh(); const go = (who, body) => claims(s.env, P[who], body, E);
  await go('boss', { do: 'role', title: 'Mate', pray: 8, weekend: 4, fixed: 3, single: true }); const r = (await go('boss', { do: 'role', title: 'Helper' })).roles; const { code } = await go('boss', { do: 'link', on: true });
  const ask = (who, i, slot = '1-14') => go(who, { do: 'ask', code, role: r[i].id, slot, days: 'weekdays', agreed: true });
  const confirm = async (who) => go('boss', { do: 'confirm', uid: P[who].uid, at: (await go('boss', { do: 'list' })).waiting.find((x) => x.uid === P[who].uid).at });
  await ask('ama', 0); await confirm('ama'); await go('boss', { do: 'again', uid: P.ama.uid }); assert.equal((await go('ama', { do: 'see', code })).mine, undefined);
  await assert.rejects(ask('kofi', 0), /already serves/); await ask('ama', 1, '1-17'); await assert.rejects(ask('kofi', 0), /already serves/); // asked, not yet confirmed
  await go('ama', { do: 'withdraw', code }); await assert.rejects(ask('kofi', 0), /already serves/);
  await ask('ama', 1, '1-17'); await confirm('ama'); assert.equal((await allowances(s.env, P.boss, {}, E)).rows.find((x) => x.uid === P.ama.uid)?.pray || 0, 0);
  await ask('kofi', 0); assert.equal((await confirm('kofi')).confirmed.length, 2);
});
