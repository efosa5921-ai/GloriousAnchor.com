import { test } from 'node:test';
import assert from 'node:assert/strict';
import { socialLinks, contactDetails, detailsText, renderAboutPage, renderPrayPage, prayerSchedule, clock, whatsappSignupHtml } from '../scripts/lib/about.js';
import { missionBody } from '../scripts/mission-pdf.js';

const site = {
  name: 'Glorious Anchor', url: 'https://gloriousanchor.com', network: 'Glorious Anchor International Network (GAIN)',
  motto: 'Connecting Nations • Empowering People • Transforming Lives', verse: 'We have this hope as an anchor for the soul.',
  contactEmail: 'info@gloriousanchor.com', whatsappChannel: 'https://whatsapp.com/channel/abc', telegramChannel: 'https://t.me/gloriousanchor',
  youtubeChannel: 'https://www.youtube.com/@gloriousanchor', xHandle: 'GloriousAnchor',
};

test('socialLinks lists every configured handle, and optional ones only when set', () => {
  assert.deepEqual(socialLinks(site).map((s) => s.key), ['whatsapp', 'telegram', 'youtube', 'x']);
  assert.equal(socialLinks(site).find((s) => s.key === 'youtube').label, '@gloriousanchor');
  assert.equal(socialLinks(site).find((s) => s.key === 'x').url, 'https://x.com/GloriousAnchor');
  const more = socialLinks({ ...site, facebookPage: 'https://www.facebook.com/gloriousanchor', instagram: '@gloriousanchor', tiktok: 'gloriousanchor' });
  assert.deepEqual(more.map((s) => s.key), ['whatsapp', 'telegram', 'youtube', 'x', 'facebook', 'instagram', 'tiktok']);
  assert.equal(more.find((s) => s.key === 'instagram').url, 'https://www.instagram.com/gloriousanchor');
  assert.equal(more.find((s) => s.key === 'tiktok').url, 'https://www.tiktok.com/@gloriousanchor');
});

test('contactDetails gives the email and website, and a phone or address when set', () => {
  assert.deepEqual(contactDetails(site).map((c) => c.name), ['Email', 'Website']);
  const more = contactDetails({ ...site, phone: '+1 (555) 010-0100', address: '1 Anchor Way' });
  assert.equal(more.find((c) => c.name === 'Phone').url, 'tel:+15550100100');
  assert.equal(more.find((c) => c.name === 'Address').url, '');
});

test('the About page shows the handles, the contact details and the mission download', () => {
  const html = renderAboutPage(site, { mission: { path: 'assets/gain-mission.pdf', bytes: 190000, pages: 8 } });
  for (const want of ['Glorious Anchor International Network', 'Connecting Nations', 'https://t.me/gloriousanchor', '@GloriousAnchor', 'mailto:info@gloriousanchor.com', 'href="../assets/gain-mission.pdf" download', 'PDF, 8 pages', 'https://gaintv.app', '"@type":"Organization"']) assert.ok(html.includes(want), want);
  assert.ok(!renderAboutPage(site).includes('gain-mission.pdf'), 'no download link without a document');
});

test('detailsText carries the same details as plain text', () => {
  const text = detailsText(site, { mission: { path: 'assets/gain-mission.pdf' } });
  for (const want of ['Website: https://gloriousanchor.com', 'Telegram: https://t.me/gloriousanchor', 'Email: info@gloriousanchor.com', 'https://gloriousanchor.com/assets/gain-mission.pdf']) assert.ok(text.includes(want), want);
});

test('missionBody keeps the document and drops the front matter, site links and Q&A', () => {
  const body = missionBody('---\ntitle: T\ndraft: true\n---\n\n## The encounters\n\nText.\n\nFor what the network does online today, read [Welcome](/articles/welcome/).\n\n## Questions this article answers\n\n### Q?\n\nA.\n');
  assert.equal(body, '## The encounters\n\nText.');
});

test('the prayer community shows only when its link is set, with its times', () => {
  assert.ok(!renderAboutPage(site).includes('id="pray"'));
  const withIt = { ...site, whatsappCommunity: 'https://chat.whatsapp.com/abc', prayerTimes: 'Monday to Friday, 6pm to 6am' };
  const html = renderAboutPage(withIt);
  for (const want of ['id="pray"', 'https://chat.whatsapp.com/abc', 'Monday to Friday, 6pm to 6am']) assert.ok(html.includes(want), want);
  assert.deepEqual(socialLinks(withIt).map((s) => s.key).slice(0, 2), ['whatsapp', 'community']);
  assert.ok(detailsText(withIt).includes('WhatsApp community: https://chat.whatsapp.com/abc'));
});

test('the prayer hours follow the clocks: EST in winter, EDT in summer, with no change in Nigeria', () => {
  const pray = { prayerDays: 'Monday to Friday', prayerFrom: '18:00', prayerTo: '06:00', prayerTimeZone: 'Africa/Lagos', prayerZoneLabel: 'Nigerian time', prayerAlsoZone: 'America/New_York' };
  assert.equal(prayerSchedule(pray, new Date('2026-11-26T20:00:00Z')).text, 'Monday to Friday, 6pm to 6am Nigerian time (12 noon to 12 midnight EST)');
  assert.equal(prayerSchedule(pray, new Date('2027-03-13T20:00:00Z')).text, 'Monday to Friday, 6pm to 6am Nigerian time (12 noon to 12 midnight EST)');
  assert.equal(prayerSchedule(pray, new Date('2027-03-14T20:00:00Z')).text, 'Monday to Friday, 6pm to 6am Nigerian time (1pm to 1am EDT)'); // US clocks go forward on 14 March 2027
  assert.equal(prayerSchedule(pray, new Date('2027-11-07T20:00:00Z')).text, 'Monday to Friday, 6pm to 6am Nigerian time (12 noon to 12 midnight EST)'); // and back on 7 November
  const s = prayerSchedule(pray, new Date('2026-11-26T20:00:00Z'));
  assert.equal(s.from, '2026-11-26T17:00:00.000Z');
  assert.equal(s.to, '2026-11-27T05:00:00.000Z');
  assert.equal(s.day, 4); // Thursday in Nigeria
  assert.deepEqual(s.days, [1, 5]);
  assert.equal(prayerSchedule({ prayerTimes: 'Every night' }).text, 'Every night');
  assert.equal(prayerSchedule({}), null);
  assert.deepEqual(['18:00', '06:30', '12:00', '00:00', '13:00', '01:00'].map(clock), ['6pm', '6:30am', '12 noon', '12 midnight', '1pm', '1am']);
});

test('the WhatsApp sign-up collects the number with consent, and only when a Buttondown newsletter is set', () => {
  assert.equal(whatsappSignupHtml(site), '');
  const html = whatsappSignupHtml({ ...site, newsletter: 'https://buttondown.com/gloriousanchor' });
  for (const want of ['action="https://buttondown.com/api/emails/embed-subscribe/gloriousanchor"', 'name="metadata__whatsapp" required', 'name="tag" value="whatsapp-updates"', 'type="checkbox" required', 'name="email" required', 'I agree to receive messages']) assert.ok(html.includes(want), want);
  assert.ok(renderAboutPage({ ...site, newsletter: 'https://buttondown.com/gloriousanchor' }).includes('id="whatsapp-updates"'));
});

test('the prayer-times page opens on the hours, with the join link, the zone checker and the set hours for no-JavaScript readers', () => {
  const s = { ...site, whatsappCommunity: 'https://chat.whatsapp.com/xyz', prayerDays: 'Monday to Friday', prayerFrom: '17:00', prayerTo: '05:00', prayerTimeZone: 'UTC', prayerZoneLabel: 'GMT' };
  const html = renderPrayPage(s, { now: new Date('2026-12-11T10:00:00Z') });
  assert.match(html, /<link rel="canonical" href="https:\/\/gloriousanchor\.com\/pray\/">/);
  assert.match(html, /id="prayTime">5pm to 5am</);
  assert.match(html, /id="prayDays">Monday to Friday</);
  assert.match(html, /href="https:\/\/chat\.whatsapp\.com\/xyz"/);
  assert.match(html, /<select id="prayZone">[\s\S]*America\/New_York/);
  assert.match(html, /window\.PRAY=\{"from":"17:00","to":"05:00","zone":"UTC","days":\[1,5\]\}/);
  assert.match(html, /Monday to Friday, 5pm to 5am GMT/);
  assert.ok(!/<\/script>[^]*<\/script>[^]*<\/script>[^]*<\/script>/.test(html.split('</head>')[0]), 'no script in the head');
  const none = renderPrayPage({ ...site });
  assert.ok(!none.includes('window.PRAY') && !none.includes('prayZone'), 'no hours set: no checker');
});

test('old links to the About page prayer section open the prayer-times page', () => {
  const html = renderAboutPage({ ...site, whatsappCommunity: 'https://chat.whatsapp.com/xyz', prayerDays: 'Monday to Friday', prayerFrom: '17:00', prayerTo: '05:00', prayerTimeZone: 'UTC' });
  assert.match(html, /location\.hash==='#pray'\)location\.replace\('\.\.\/pray\/'\)/);
  assert.match(html, /href="\.\.\/pray\/">Prayer times in your time zone</);
});
