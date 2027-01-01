/* Know Jesus, the prayer clock, testimonies and events: previews until live, every language complete, events correct. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { outreachFiles, outreachUrls, renderEvents, renderKnowJesus, validateEvents, eventIcs } from '../scripts/lib/outreach.js';
import { KNOW_JESUS } from '../scripts/lib/know-jesus-text.js';

const site = { name: 'GA', url: 'https://ga.example', verse: 'v', firebase: { apiKey: 'a', authDomain: 'b', projectId: 'c', appId: 'd' }, membersOpen: true, prayerRoom: { bridge: 'https://b.example' } };
const E = [{ id: 'one-day', title: 'A, day', start: '2027-01-15', text: 'x' }, { id: 'meeting', title: 'M', start: '2027-02-01T17:00:00Z', text: 'y' }];

test('everything is an unlisted preview until it is named as live', () => {
  const files = outreachFiles(site, E, new Date('2027-01-01')); assert.ok(files.length >= 11);
  for (const [name, text] of files) { assert.match(name, /^drafts\//); if (name.endsWith('.html')) assert.match(text, /noindex/); }
  assert.deepEqual(outreachUrls(site), []);
});

test('a live page moves, and only the languages that are ready go with it', () => {
  const s = { ...site, pages: { live: ['know-jesus', 'events'], languages: ['fr'] } }; const names = outreachFiles(s, E, new Date('2027-01-01')).map(([n]) => n);
  for (const n of ['know-jesus/index.html', 'know-jesus/fr/index.html', 'drafts/know-jesus/yo/index.html', 'events/index.html', 'events/one-day.ics', 'drafts/testimonies/index.html']) assert.ok(names.includes(n), n);
  const en = renderKnowJesus(s); assert.ok(!en.includes('noindex') && !en.includes('/drafts/') && en.includes('href="/know-jesus/fr/"') && !en.includes('Yorùbá')); assert.match(renderKnowJesus(s, 'yo'), /noindex/);
  assert.deepEqual(outreachUrls(s), ['/know-jesus/', '/know-jesus/fr/', '/events/']);
});

test('every language says everything the English does', () => {
  const shape = (v) => (Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : Boolean(v));
  for (const [k, t] of Object.entries(KNOW_JESUS)) assert.deepEqual(shape(t), shape(KNOW_JESUS.en), k);
});

test('events: bad ones are left out, past ones go, and the calendar file is right', () => {
  const warned = []; assert.equal(validateEvents([...E, { id: 'x y', title: 'No', start: '2027-01-01' }, { id: 'nowhen', title: 'No', start: 'soon' }], (m) => warned.push(m)).length, 2); assert.equal(warned.length, 2);
  assert.match(renderEvents(site, E, new Date('2027-01-15T20:00:00Z')), /id="one-day"/); assert.doesNotMatch(renderEvents(site, E, new Date('2027-01-17')), /id="one-day"/);
  const ics = eventIcs(E[0], site); assert.match(ics, /DTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270116/); assert.match(ics, /SUMMARY:A\\, day/); assert.match(eventIcs(E[1], site), /DTSTART:20270201T170000Z\r\nDTEND:20270201T180000Z/);
});
