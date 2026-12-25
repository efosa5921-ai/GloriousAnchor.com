#!/usr/bin/env node
/**
 * End-to-end check of the members' area against Firebase's local emulators (no real project, no real accounts).
 * Not part of `npm test`, because it needs Java, the emulators and a browser:
 *
 *   npx firebase-tools emulators:exec --only auth,firestore --project demo-ga "node test/members.e2e.mjs"
 *
 * Part 1 checks firestore.rules through the database's own REST interface, as different people.
 * Part 2 drives the real page in headless Chromium: email-link sign-in, profile, group links, admin, deletion.
 * PLAYWRIGHT=/path/to/playwright/index.mjs when it is not installed in this folder; SHOTS=dir to keep screenshots.
 */
import http from 'node:http';
import path from 'node:path';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { renderMembersPage, renderPrivacyPage } from '../scripts/lib/members.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'demo-ga';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const STORE = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const DOCS = `http://${STORE}/v1/projects/${PROJECT}/databases/(default)/documents`;
const IDT = `http://${AUTH}/identitytoolkit.googleapis.com/v1`;
const SHOTS = process.env.SHOTS || '';

let passed = 0;
const ok = (name) => { passed += 1; console.log(`  ✓ ${name}`); };
const post = async (url, body, headers = {}) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};

// ---- people -------------------------------------------------------------------------------------------------------

async function latestLink(email) {
  const { oobCodes = [] } = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const mine = oobCodes.filter((c) => c.email === email);
  assert.ok(mine.length, `no sign-in link was sent to ${email}`);
  return mine[mine.length - 1];
}
/** A person who proved their email by opening the link we sent. */
async function verified(email) {
  await post(`${IDT}/accounts:sendOobCode?key=fake`, { requestType: 'EMAIL_SIGNIN', email, continueUrl: 'http://127.0.0.1/members/' });
  const { oobCode } = await latestLink(email);
  const { json } = await post(`${IDT}/accounts:signInWithEmailLink?key=fake`, { email, oobCode });
  assert.ok(json.idToken, 'email-link sign-in failed');
  return { uid: json.localId, token: json.idToken, email };
}
/** A person with a password account whose email was never proved. */
async function unverified(email) {
  const { json } = await post(`${IDT}/accounts:signUp?key=fake`, { email, password: 'not-a-real-password', returnSecureToken: true });
  return { uid: json.localId, token: json.idToken, email };
}
const OWNER = { Authorization: 'Bearer owner' }; // the emulator's way of acting as the project owner, past the rules

// ---- the database, as a given person ------------------------------------------------------------------------------

const val = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) }
  : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : v instanceof Date ? { timestampValue: v.toISOString() } : { nullValue: null });
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const auth = (who) => (who ? (who.token ? { Authorization: `Bearer ${who.token}` } : who) : {});

/** Write a document; `stamp` lists the fields the server sets to "now", as the page does. */
async function write(who, docPath, data, stamp = []) {
  const name = `projects/${PROJECT}/databases/(default)/documents/${docPath}`;
  const w = { update: { name, fields: fields(data) } };
  if (stamp.length) w.updateTransforms = stamp.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' }));
  return (await post(`${DOCS}:commit`, { writes: [w] }, auth(who))).status;
}
const get = async (who, docPath) => fetch(`${DOCS}/${docPath}`, { headers: auth(who) });
const del = async (who, docPath) => (await fetch(`${DOCS}/${docPath}`, { method: 'DELETE', headers: auth(who) })).status;

/** Ask for the group links meant for one audience, as the page does. */
async function ask(who, audience) {
  const structuredQuery = { from: [{ collectionId: 'groups' }], where: { fieldFilter: { field: { fieldPath: 'audience' }, op: 'EQUAL', value: { stringValue: audience } } } };
  const res = await fetch(`${DOCS}:runQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth(who) }, body: JSON.stringify({ structuredQuery }) });
  const json = await res.json().catch(() => null);
  return { status: res.status, labels: Array.isArray(json) ? json.filter((r) => r.document).map((r) => r.document.fields.label.stringValue) : [] };
}

const profileOf = (who, extra = {}) => ({ name: 'Ada Obi', country: 'Canada', role: 'Member', teams: ['prayer'], email: who.email, agreed: true, ...extra });
const STAMPS = ['createdAt', 'updatedAt'];

async function rules() {
  console.log('Access rules');
  const ada = await verified('ada@example.org');
  const ben = await verified('ben@example.org');
  const eve = await unverified('eve@example.org');
  const boss = await verified('boss@example.org');
  assert.equal(await write(OWNER, `admins/${boss.email}`, { since: 'test' }), 200);

  assert.equal((await get(null, `members/${ada.uid}`)).status, 403);
  assert.equal((await get(null, 'groups')).status, 403);
  ok('a visitor who is not signed in can read nothing');

  assert.equal(await write(eve, `members/${eve.uid}`, profileOf(eve), STAMPS), 403);
  assert.equal((await get(eve, 'groups')).status, 403);
  ok('an account whose email was never proved can read and write nothing');

  assert.equal(await write(ada, `members/${ada.uid}`, profileOf(ada, { church: 'Grace Chapel', phone: '+1 416 555 0100' }), STAMPS), 200);
  ok('a member can save their own profile');

  assert.equal(await write(ben, `members/${ada.uid}`, profileOf(ben), STAMPS), 403, "writing someone else's profile");
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ada), STAMPS), 403, "claiming someone else's email");
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { admin: true }), STAMPS), 403, 'an extra field');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { role: 'Administrator' }), STAMPS), 403, 'a role not on the form');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { teams: ['prayer', 'leaders'] }), STAMPS), 403, 'a team not on the form');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { name: 'B' }), STAMPS), 403, 'a one-letter name');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { phone: 'call me <script>' }), STAMPS), 403, 'a phone that is not a number');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { agreed: false }), STAMPS), 403, 'without agreeing to the notice');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben, { createdAt: new Date('2020-01-01') }), ['updatedAt']), 403, 'a made-up joining date');
  assert.equal(await write(ben, `members/${ben.uid}`, profileOf(ben), STAMPS), 200, 'the same profile without the fault is accepted');
  ok('a profile that breaks the rules is refused (9 ways)');

  assert.equal((await get(ben, `members/${ada.uid}`)).status, 403);
  assert.equal((await get(ben, 'members')).status, 403);
  assert.equal((await get(ada, `members/${ada.uid}`)).status, 200);
  ok("a member can read their own profile but nobody else's, and cannot list members");

  const saved = (await (await get(ada, `members/${ada.uid}`)).json()).fields;
  const again = { ...profileOf(ada, { country: 'Nigeria' }), createdAt: new Date(saved.createdAt.timestampValue) };
  assert.equal(await write(ada, `members/${ada.uid}`, again, ['updatedAt']), 200);
  assert.equal(await write(ada, `members/${ada.uid}`, { ...again, createdAt: new Date('2020-01-01') }, ['updatedAt']), 403);
  ok('a member can change their profile, but not the date they joined');

  const group = { label: 'GAIN Main Sanctuary', url: 'https://chat.whatsapp.com/example', order: 1, audience: 'all' };
  const pastors = { label: 'Pastors', url: 'https://chat.whatsapp.com/pastors', order: 2, audience: 'pastors' };
  const media = { label: 'Media', url: 'https://chat.whatsapp.com/media', order: 3, audience: 'media' };
  assert.equal(await write(ada, 'groups/main', group), 403);
  assert.equal(await write(boss, 'groups/main', group), 200);
  assert.equal(await write(boss, 'groups/pastors', pastors), 200);
  assert.equal(await write(boss, 'groups/media', media), 200);
  assert.equal(await write(boss, 'groups/bad', { ...group, url: 'http://insecure.example' }), 403);
  assert.equal(await write(boss, 'groups/bad', { ...group, url: 'javascript:alert(1)' }), 403);
  assert.equal(await write(boss, 'groups/bad', { ...group, order: 0 }), 403);
  assert.equal(await write(boss, 'groups/bad', { ...group, audience: 'everyone' }), 403);
  assert.equal(await write(boss, 'groups/bad', { label: 'No audience', url: 'https://x.example', order: 1 }), 403);
  assert.equal(await del(ada, 'groups/main'), 403);
  ok('only an administrator can change the group links, and only to https links with a known audience');

  assert.deepEqual(await ask(ada, 'all'), { status: 200, labels: ['GAIN Main Sanctuary'] });
  assert.equal((await get(ada, 'groups/main')).status, 200);
  assert.equal((await ask(ada, 'pastors')).status, 403);
  assert.equal((await ask(ada, 'media')).status, 403);
  assert.equal((await get(ada, 'groups/pastors')).status, 403, 'asking for the link by its name');
  assert.equal((await get(ada, 'groups')).status, 403, 'asking for every link at once');
  assert.equal((await ask(eve, 'all')).status, 403);
  ok('a member who is not approved gets the open links and is refused the pastors and media links, however they ask');

  const stamp = ['updatedAt'];
  assert.equal(await write(ada, `approvals/${ada.uid}`, { teams: ['pastors'], declined: [] }, stamp), 403);
  assert.equal(await write(ben, `approvals/${ada.uid}`, { teams: ['pastors'], declined: [] }, stamp), 403);
  assert.equal(await write(boss, `approvals/${ada.uid}`, { teams: ['admins'], declined: [] }, stamp), 403, 'a team that needs no approval');
  assert.equal(await write(boss, `approvals/${ada.uid}`, { teams: ['pastors'], declined: ['media'] }, stamp), 200);
  ok('nobody can approve themselves or anyone else; an administrator can');

  assert.deepEqual(await ask(ada, 'pastors'), { status: 200, labels: ['Pastors'] });
  assert.equal((await get(ada, 'groups/pastors')).status, 200);
  assert.equal((await ask(ada, 'media')).status, 403, 'approved for one team only');
  assert.equal((await ask(ben, 'pastors')).status, 403, 'another member is still refused');
  assert.equal((await get(ada, `approvals/${ada.uid}`)).status, 200);
  assert.equal((await get(ben, `approvals/${ada.uid}`)).status, 403);
  assert.equal((await get(ada, 'approvals')).status, 403);
  assert.equal((await get(boss, 'approvals')).status, 200);
  assert.equal((await get(boss, 'groups')).status, 200);
  ok('an approved member gets that team\'s link and no other; decisions are private to the member and administrators');

  assert.equal(await write(boss, `approvals/${ada.uid}`, { teams: [], declined: ['pastors', 'media'] }, stamp), 200);
  assert.equal((await ask(ada, 'pastors')).status, 403);
  assert.equal(await del(ben, `approvals/${ada.uid}`), 403);
  assert.equal(await del(ada, `approvals/${ada.uid}`), 200);
  assert.equal((await ask(ada, 'pastors')).status, 403);
  ok('removing an approval takes the link away again; deleting the record never gives access');

  assert.equal((await get(boss, 'members')).status, 200);
  assert.equal((await get(boss, `members/${ada.uid}`)).status, 200);
  ok('an administrator can read every profile');

  assert.equal(await write(ada, `admins/${ada.email}`, { since: 'now' }), 403);
  assert.equal((await get(ada, `admins/${boss.email}`)).status, 403);
  assert.equal((await get(ada, `admins/${ada.email}`)).status, 404, 'allowed to look, and not there');
  assert.equal((await get(boss, `admins/${boss.email}`)).status, 200);
  assert.equal(await write(ada, 'notes/x', { a: 'b' }), 403);
  ok('nobody can make themselves an administrator or write anywhere else');

  assert.equal(await del(ben, `members/${ada.uid}`), 403);
  assert.equal(await del(ada, `members/${ada.uid}`), 200);
  assert.equal((await get(OWNER, `members/${ada.uid}`)).status, 404);
  ok('a member can delete their own profile; another member cannot');
  for (const id of ['main', 'pastors', 'media']) await del(OWNER, `groups/${id}`);
  await del(OWNER, `approvals/${ben.uid}`);
}

// ---- the page, in a browser ---------------------------------------------------------------------------------------

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
function serve(extra = {}) {
  const site = { ...extra, name: 'Glorious Anchor', network: 'Glorious Anchor International Network (GAIN)', contactEmail: 'info@example.org',
    firebase: { apiKey: 'fake-api-key', authDomain: `${PROJECT}.firebaseapp.com`, projectId: PROJECT, appId: '1:1:web:1' } };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/members/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(renderMembersPage(site, { emulator: { auth: AUTH, firestore: STORE } })); return; }
      if (url.pathname === '/privacy/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(renderPrivacyPage(site)); return; }
      const file = path.join(ROOT, 'src', path.normalize(url.pathname));
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(body);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { site.url = `http://127.0.0.1:${server.address().port}`; resolve({ server, site }); }));
}

async function browser() {
  console.log('The page');
  const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
  const { server, site } = await serve();
  const b = await chromium.launch();
  const shot = async (page, name) => { if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };
  const visible = (page, id) => page.locator(`#${id}`).waitFor({ state: 'visible', timeout: 15000 });
  const errors = [];
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on('request', (r) => { const h = new URL(r.url()).host; if (h !== new URL(site.url).host && h !== AUTH && h !== STORE) errors.push(`request to another host: ${r.url()}`); });
  };
  try {
    // A phone-sized visitor signs in with the emailed link, in the same browser.
    const phone = await b.newContext({ viewport: { width: 390, height: 844 } });
    const page = await phone.newPage(); watch(page);
    await page.goto(`${site.url}/members/`);
    await visible(page, 'mSignedOut');
    await shot(page, '1-sign-in');
    await page.fill('#mEmail', 'not-an-email');
    await page.click('#mEmailForm button');
    assert.match(await page.textContent('#mStatus'), /enter your email/i);
    await page.fill('#mEmail', 'Grace@Example.org');
    await page.click('#mEmailForm button');
    await visible(page, 'mLinkSent');
    assert.equal(await page.textContent('#mSentTo'), 'grace@example.org');
    await shot(page, '2-check-your-email');
    ok('asking for a sign-in link shows "Check your email"');

    const link = await latestLink('grace@example.org');
    assert.ok(link.oobLink.includes(encodeURIComponent(`${site.url}/members/`)), 'the link returns to the members page');
    await page.goto(link.oobLink);
    await visible(page, 'mProfile');
    assert.equal(new URL(page.url()).search, '', 'the one-time code is removed from the address bar');
    assert.match(await page.textContent('#mProfileTitle'), /Tell us about yourself/);
    assert.equal(await page.textContent('#mWho'), 'grace@example.org');
    await shot(page, '3-new-profile');
    ok('opening the link signs the visitor in and asks for their profile');

    await page.click('#mSave');
    assert.match(await page.textContent('#mStatus'), /first name/i);
    await page.fill('#mFirst', 'Grace');
    await page.click('#mSave');
    assert.match(await page.textContent('#mStatus'), /last name/i, 'a first name alone is not enough');
    await page.fill('#mLast', 'Okafor');
    await page.fill('#mCountry', 'United Kingdom');
    await page.fill('#mChurch', 'Living Word Assembly');
    await page.selectOption('#mRole', 'Pastor');
    await page.check('input[name="teams"][value="prayer"]');
    await page.check('input[name="teams"][value="pastors"]');
    await page.fill('#mPhone', 'abc');
    await page.click('#mSave');
    assert.match(await page.textContent('#mStatus'), /phone number/i);
    await page.fill('#mPhone', '+44 7700 900123');
    await page.click('#mSave');
    assert.match(await page.textContent('#mStatus'), /privacy notice/i);
    await page.check('#mAgree');
    await page.click('#mSave');
    await visible(page, 'mHome');
    assert.equal(await page.textContent('#mWelcome'), 'Welcome, Grace');
    const facts = await page.textContent('#mFacts');
    for (const t of ['Grace Okafor', 'grace@example.org', 'United Kingdom', 'Living Word Assembly', 'Pastor', 'Prayer warriors, Pastors and heads of ministry', '+44 7700 900123']) assert.ok(facts.includes(t), `the home page shows ${t}`);
    assert.equal(await page.isVisible('#mAdmin'), false);
    await page.locator('#mNoGroups').waitFor({ state: 'visible' });
    assert.match(await page.textContent('#mWaiting'), /Pastors and heads of ministry: waiting for approval/);
    await shot(page, '4-members-home');
    ok('the profile form checks its fields, saves, and the members\' home shows the profile');

    await page.reload();
    await visible(page, 'mHome');
    ok('the member is still signed in after closing and reopening the page');

    // Grace becomes an administrator (the owner does this in the Firebase console) and adds a group link.
    const everyone = await (await get(OWNER, 'members')).json();
    const graceUid = everyone.documents.find((d) => d.fields.email.stringValue === 'grace@example.org').name.split('/').pop();
    assert.equal(await write(OWNER, `admins/grace@example.org`, { since: 'test' }), 200);
    await page.reload();
    await visible(page, 'mAdmin');
    assert.equal(await page.locator('#mWaiting li').count(), 0, 'an administrator is not kept waiting for links they already see');
    await page.fill('#mGroupLabel', 'Pastors and heads of ministry');
    await page.fill('#mGroupUrl', 'http://not-secure.example');
    await page.click('#mGroupForm button[type="submit"]');
    assert.match(await page.textContent('#mStatus'), /https/);
    const addLink = async (label, url, audience, order, note = '') => {
      await page.fill('#mGroupLabel', label); await page.fill('#mGroupUrl', url); await page.selectOption('#mGroupAudience', audience);
      await page.fill('#mGroupNote', note); await page.fill('#mGroupOrder', String(order));
      await page.click('#mGroupForm button[type="submit"]');
      await page.locator('#mGroups .members__group', { hasText: label }).waitFor();
    };
    await addLink('Pastors and heads of ministry', 'https://chat.whatsapp.com/pastors-example', 'pastors', 2, 'For pastors and those who lead a ministry');
    await addLink('Media team', 'https://chat.whatsapp.com/media-example', 'media', 3);
    await addLink('GAIN Main Sanctuary', 'https://chat.whatsapp.com/main-example', 'all', 1);
    assert.deepEqual(await page.locator('#mGroups .members__group').allTextContents(), ['GAIN Main Sanctuary', 'Pastors and heads of ministry', 'Media team']);
    assert.deepEqual(await page.locator('#mGroups .members__audience').allTextContents(), ['Every member sees this', 'Only approved: Pastors and heads of ministry', 'Only approved: Media team']);
    assert.equal(await page.isVisible('#mNoRequests'), true);
    ok('an administrator can add group links, in the order they choose, and say who sees each one');

    // Another member, on a desktop, opens their link in a different browser from the one that asked for it.
    await post(`${IDT}/accounts:sendOobCode?key=fake`, { requestType: 'EMAIL_SIGNIN', email: 'tunde@example.org', continueUrl: `${site.url}/members/` });
    const desk = await b.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
    const p2 = await desk.newPage(); watch(p2);
    const tundeLink = (await latestLink('tunde@example.org')).oobLink;
    await p2.goto(tundeLink);
    await visible(p2, 'mConfirmEmail');
    await p2.fill('#mConfirm', 'tunde@example.org');
    await p2.click('#mConfirmEmail button');
    await visible(p2, 'mProfile');
    await p2.fill('#mFirst', 'Tunde'); await p2.fill('#mLast', 'Bello'); await p2.fill('#mCountry', 'Nigeria'); await p2.check('#mAgree');
    await p2.check('input[name="teams"][value="pastors"]'); await p2.check('input[name="teams"][value="media"]');
    await p2.click('#mSave');
    await visible(p2, 'mHome');
    await p2.locator('#mGroups li').first().waitFor();
    const linksOf = async (pg) => pg.locator('#mGroups .members__group').allTextContents();
    assert.deepEqual(await linksOf(p2), ['GAIN Main Sanctuary']);
    assert.equal(await p2.getAttribute('#mGroups li:first-child a', 'href'), 'https://chat.whatsapp.com/main-example');
    assert.ok(!(await p2.content()).includes('pastors-example') && !(await p2.content()).includes('media-example'), 'the hidden links are nowhere in the page');
    assert.deepEqual(await p2.locator('#mWaiting li').allTextContents(), [
      'Pastors and heads of ministry: waiting for approval. The link will appear here once an administrator has approved you.',
      'Media team: waiting for approval. The link will appear here once an administrator has approved you.']);
    assert.equal(await p2.isVisible('#mAdmin'), false);
    assert.equal(await p2.locator('#mGroups .members__tools').count(), 0);
    await shot(p2, '6-member-waiting-dark');
    ok('a link opened in a different browser asks for the email, then signs in; a new member sees only the open link and is told the others await approval');

    // The administrator sees the two requests, approves one and declines the other.
    await page.reload();
    await visible(page, 'mAdmin');
    await page.locator('#mRequests li').nth(1).waitFor();
    assert.equal(await page.locator('#mRequests li').count(), 2, 'two requests, both from Tunde, none from the administrator herself');
    assert.match(await page.locator('#mRequests li').first().textContent(), /Tunde Bello.*tunde@example\.org · Nigeria · Member.*Pastors and heads of ministry/s);
    assert.match(await page.textContent('#mCount'), /2 members have a profile/);
    await shot(page, '5-admin-requests');
    await page.locator('#mRequests li', { hasText: 'Pastors and heads of ministry' }).getByRole('button', { name: 'Approve' }).click();
    await page.locator('#mApproved li').first().waitFor();
    await page.locator('#mRequests li', { hasText: 'Media team' }).getByRole('button', { name: 'Decline' }).click();
    await page.locator('#mNoRequests').waitFor({ state: 'visible' });
    assert.match(await page.textContent('#mApproved'), /Tunde Bello.*Pastors and heads of ministry/s);
    assert.equal(await page.locator('#mApproved li').count(), 1);
    await p2.reload();
    await p2.locator('#mGroups li').nth(1).waitFor();
    assert.deepEqual(await linksOf(p2), ['GAIN Main Sanctuary', 'Pastors and heads of ministry']);
    assert.deepEqual(await p2.locator('#mWaiting li').allTextContents(), ['Media team: your request was not approved. If you think this is a mistake, write to info@example.org.']);
    await shot(p2, '7-member-approved-dark');
    ok('after approval the member sees the pastors link; the declined request says so, and the media link stays hidden');

    await page.locator('#mApproved li').getByRole('button', { name: 'Remove approval' }).click();
    await page.locator('#mNoApproved').waitFor({ state: 'visible' });
    await p2.reload();
    await p2.locator('#mWaiting li').nth(1).waitFor();
    assert.deepEqual(await linksOf(p2), ['GAIN Main Sanctuary']);
    ok('removing the approval takes the pastors link away again');

    await p2.click('#mEdit');
    await visible(p2, 'mProfile');
    assert.equal(await p2.inputValue('#mFirst'), 'Tunde'); assert.equal(await p2.inputValue('#mLast'), 'Bello');
    assert.equal(await p2.isVisible('#mAgreeRow'), false);
    await p2.fill('#mCountry', 'Ghana');
    await p2.click('#mSave');
    await visible(p2, 'mHome');
    assert.ok((await p2.textContent('#mFacts')).includes('Ghana'));
    ok('a member can edit their profile');

    await p2.click('#mSignOut');
    await visible(p2, 'mSignedOut');
    await p2.reload();
    await visible(p2, 'mSignedOut');
    ok('signing out returns to the sign-in panel and stays signed out');

    // A used link does not work twice.
    await p2.goto(tundeLink);
    await visible(p2, 'mConfirmEmail');
    await p2.fill('#mConfirm', 'tunde@example.org');
    await p2.click('#mConfirmEmail button');
    await visible(p2, 'mSignedOut');
    assert.match(await p2.textContent('#mStatus'), /expired or was already used/);
    ok('a sign-in link that was already used is refused, in plain words');

    // Grace deletes her account.
    page.once('dialog', (d) => d.accept());
    await page.click('#mDelete');
    await visible(page, 'mSignedOut');
    assert.match(await page.textContent('#mStatus'), /have been deleted/);
    assert.equal((await get(OWNER, `members/${graceUid}`)).status, 404);
    const { json: lookup } = await post(`${IDT}/accounts:lookup?key=fake`, { localId: [graceUid] }, OWNER);
    assert.equal((lookup.users || []).length, 0);
    ok('deleting an account removes both the profile and the sign-in account');

    const priv = await desk.newPage();
    await priv.goto(`${site.url}/privacy/`);
    assert.equal(await priv.textContent('h1'), 'Privacy notice');
    await shot(priv, '8-privacy-dark');

    assert.deepEqual(errors, [], 'no page errors and no requests to other hosts');
    ok('no page errors, and the page contacted nothing but our site and the sign-in service');
  } finally {
    await b.close();
    server.close();
  }
}

/** The same page with the approval step switched off (site.membersApproval false): every link is for every member. */
async function simple() {
  console.log('The page, with the approval step off');
  const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
  const { server, site } = await serve({ membersApproval: false });
  const b = await chromium.launch();
  const visible = (page, id) => page.locator(`#${id}`).waitFor({ state: 'visible', timeout: 15000 });
  const errors = [];
  const signIn = async (email, name, teams) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${site.url}/members/`);
    await visible(page, 'mSignedOut');
    await page.fill('#mEmail', email); await page.click('#mEmailForm button');
    await visible(page, 'mLinkSent');
    await page.goto((await latestLink(email)).oobLink);
    await visible(page, 'mProfile');
    assert.ok(!/approv/i.test(await page.textContent('#mProfile')), 'the profile form does not mention approval');
    await page.fill('#mFirst', name.slice(0, name.lastIndexOf(' '))); await page.fill('#mLast', name.slice(name.lastIndexOf(' ') + 1)); await page.fill('#mCountry', 'Ghana');
    for (const t of teams) await page.check(`input[name="teams"][value="${t}"]`);
    await page.check('#mAgree'); await page.click('#mSave');
    await visible(page, 'mHome');
    return page;
  };
  try {
    const admin = await signIn('ama@example.org', 'Ama Mensah', ['prayer']);
    assert.equal(await write(OWNER, 'admins/ama@example.org', { since: 'test' }), 200);
    await admin.reload();
    await visible(admin, 'mAdmin');
    assert.ok(!/approv/i.test(await admin.textContent('#mAdmin')), 'the administrators\' card does not mention approval');
    assert.equal(await admin.locator('#mGroupAudience').count(), 0, 'there is no choice of who sees a link');
    await admin.fill('#mGroupLabel', 'Main Sanctuary'); await admin.fill('#mGroupUrl', 'https://chat.whatsapp.com/main');
    await admin.fill('#mGroupOrder', '1'); await admin.click('#mGroupForm button[type="submit"]');
    await admin.locator('#mGroups .members__group', { hasText: 'Main Sanctuary' }).waitFor();
    ok('an administrator adds a link without choosing who sees it, and sees nothing about approval');

    const member = await signIn('kofi@example.org', 'Kofi Boateng', ['pastors', 'media']);
    await member.locator('#mGroups .members__group', { hasText: 'Main Sanctuary' }).waitFor();
    assert.equal(await member.locator('#mWaiting li').count(), 0, 'nobody is told they are waiting for approval');
    assert.ok((await member.textContent('#mFacts')).includes('Pastors and heads of ministry, Media team'), 'the teams are still recorded');
    ok('a member who ticks pastors or media sees the link and is not left waiting');

    await admin.reload();
    await visible(admin, 'mAdmin');
    await admin.locator('#mCount', { hasText: '2 members have a profile.' }).waitFor();
    await admin.locator('#mGroups li', { hasText: 'Main Sanctuary' }).locator('button', { hasText: 'Edit' }).click();
    await admin.fill('#mGroupNote', 'Our 24/7 prayer room'); await admin.click('#mGroupForm button[type="submit"]');
    await admin.locator('#mGroups li', { hasText: 'Our 24/7 prayer room' }).waitFor();
    assert.deepEqual(errors, [], 'no page errors');
    ok('the administrator sees the member count and can change a link; no page errors');
  } finally {
    await b.close();
    server.close();
  }
}

/** Start from nothing: no accounts, no data. */
async function reset() {
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await fetch(`http://${STORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}

await reset();
await rules();
if (!process.argv.includes('--rules-only')) { await reset(); await browser(); await reset(); await simple(); }
console.log(`\n${passed} checks passed`);
