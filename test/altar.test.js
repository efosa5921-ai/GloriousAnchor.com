import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createDecipheriv, hkdfSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { settle, nextStart, seal, BOOK } from '../bridge/altar.js';
import { renderMembersPage, renderPrivacyPage } from '../scripts/lib/members.js';

// The altar's own rules. The rest is in test/altar.e2e.mjs (npm run test:altar), against the emulators.
const book = (people, over = {}) => ({ ...structuredClone(BOOK), places: 1, ...over, people: Object.fromEntries(Object.entries(people).map(([k, p]) => [k, { name: k, slots: [], wants: [], away: {}, news: [], ...p }])) });

test('two members who want each other\'s full watch change places, both at once', () => {
  const b = book({ ann: { slots: ['1-03'], wants: [{ from: '1-03', to: '2-06', at: 1 }] }, ben: { slots: ['2-06'], wants: [{ from: '2-06', to: '1-03', at: 2 }] } });
  assert.equal(settle(b).length, 2);
  assert.deepEqual([b.people.ann.slots, b.people.ben.slots, b.people.ann.wants, b.people.ben.wants], [['2-06'], ['1-03'], [], []]);
});

test('a free place goes to whoever asked first, and frees a place for the next', () => {
  const b = book({
    ann: { slots: ['1-03'], wants: [{ from: '1-03', to: '3-00', at: 5 }] },
    ben: { slots: ['2-06'], wants: [{ from: '2-06', to: '3-00', at: 9 }] },
    cat: { wants: [{ from: null, to: '1-03', at: 7 }] },
  });
  assert.deepEqual(settle(b).map((m) => m.uid), ['ann', 'cat']);
  assert.deepEqual([b.people.ann.slots, b.people.ben.slots, b.people.cat.slots], [['3-00'], ['2-06'], ['1-03']]);
  assert.equal(b.people.ben.wants.length, 1, 'still waiting, and still on the watch they had');
});

test('nobody is moved into a full watch, and a wish that no longer makes sense is dropped', () => {
  const b = book({ ann: { slots: ['1-03'], wants: [{ from: '4-00', to: '2-06', at: 1 }] }, ben: { slots: ['2-06'] }, cat: { slots: ['1-06'], wants: [{ from: '1-06', to: '2-06', at: 2 }] } });
  assert.deepEqual(settle(b), []);
  assert.deepEqual(b.people.ann.wants, []); assert.equal(b.people.cat.wants.length, 1);
});

test('waiting for an extra watch never takes a member past the most they may hold', () => {
  const b = book({ ann: { slots: ['1-03', '1-06', '1-09'], wants: [{ from: null, to: '5-00', at: 1 }] } }, { most: 3 });
  assert.deepEqual(settle(b), []); assert.equal(b.people.ann.slots.length, 3);
});

test('a watch is found in the week ahead, and the one going on now counts as this week\'s', () => {
  const now = new Date('2026-12-28T10:30:00Z'); // a Monday
  assert.equal(nextStart('1-09', now, 3).toISOString(), '2026-12-28T09:00:00.000Z');
  assert.equal(nextStart('1-09', now).toISOString(), '2027-01-04T09:00:00.000Z');
  assert.equal(nextStart('1-06', now, 3).toISOString(), '2027-01-04T06:00:00.000Z');
  assert.equal(nextStart('0-21', now, 3).toISOString(), '2027-01-03T21:00:00.000Z');
});

test('a reminder is encrypted for one browser, as the Web Push standard says', async () => {
  const phone = createECDH('prime256v1'); phone.generateKeys(); const auth = Buffer.from('0123456789abcdef');
  const sealed = Buffer.from(await seal({ p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') }, '{"title":"Watch"}'));
  assert.ok(!sealed.includes('Watch'));
  const salt = sealed.subarray(0, 16); const ours = sealed.subarray(21, 86); assert.equal(sealed[20], 65);
  const secret = hkdfSync('sha256', phone.computeSecret(ours), auth, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), ours]), 32);
  const d = createDecipheriv('aes-128-gcm', Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16)), Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12)));
  d.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([d.update(sealed.subarray(86, -16)), d.final()]);
  assert.equal(plain.at(-1), 2); assert.equal(plain.subarray(0, -1).toString(), '{"title":"Watch"}');
});

test('the daily guide has a scripture and prayer points for every day of the month', async () => {
  const days = JSON.parse(await readFile(new URL('../src/members/guide.json', import.meta.url), 'utf8'));
  assert.equal(days.length, 31);
  for (const d of days) { assert.ok(d.title && d.text.length > 30 && /^[1-3]? ?[A-Z][a-z]+ \d+:\d+(-\d+)?$/.test(d.ref), d.ref); assert.equal(d.points.length, 3); assert.doesNotMatch(d.text, /[{}]| [,.;:?!]/); }
});

test('the altar is on the page only where there is a bridge, and every control the script uses exists', async () => {
  const site = { name: 'X', url: 'https://x.example', contactEmail: 'a@x.example', firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' } };
  assert.doesNotMatch(renderMembersPage(site), /tAltar/); assert.doesNotMatch(renderPrivacyPage(site), /prayer-altar/);
  const on = { ...site, prayerRoom: { bridge: 'https://b.example' } }; const html = renderMembersPage(on);
  const script = await readFile(new URL('../src/members/altar.js', import.meta.url), 'utf8');
  for (const [, id] of script.matchAll(/\$\('([a-zA-Z]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), `#${id} is on the page`);
  assert.equal((html.match(/<div\b/g) || []).length, (html.match(/<\/div>/g) || []).length, 'every section is closed');
  for (const id of ['prayer-altar', 'prayer-requests', 'reminders']) assert.ok(renderPrivacyPage(on).includes(`id="${id}"`));
});

test('a phone shows the reminder it is sent, and a tap opens only our own pages', async () => {
  const vm = await import('node:vm'); const on = {}; const shown = []; const opened = [];
  const self = { location: new URL('https://x.example/sw.js'), addEventListener: (k, f) => { on[k] = f; }, registration: { scope: 'https://x.example/', showNotification: async (title, o) => { shown.push({ title, ...o }); } }, clients: { openWindow: async (u) => { opened.push(u); } } };
  vm.runInNewContext(await readFile(new URL('../src/sw.js', import.meta.url), 'utf8'), { self, URL, caches: {} });
  const event = (over) => ({ waitUntil: () => {}, ...over });
  on.push(event({ data: { json: () => ({ title: 'Your prayer watch is about to begin', body: 'It starts at 6:00 AM.', url: '/members/#altar', tag: 'watch' }) } }));
  on.push(event({ data: { json: () => { throw new Error('unreadable'); } } })); on.push(event({ data: null }));
  assert.deepEqual(shown.map((n) => n.title), ['Your prayer watch is about to begin', 'Glorious Anchor', 'Glorious Anchor']); assert.equal(shown[0].icon, 'https://x.example/assets/icon-192.png');
  for (const url of [shown[0].data.url, 'https://evil.example/', 'javascript:alert(1)']) on.notificationclick(event({ notification: { close() {}, data: { url } } }));
  assert.deepEqual(opened, ['https://x.example/members/#altar', 'https://x.example/members/', 'https://x.example/members/']);
});
