import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { firebaseConfig, renderMembersPage, renderPrivacyPage, TEAMS, APPROVAL_TEAMS, ROLES } from '../scripts/lib/members.js';

const site = {
  name: 'Glorious Anchor', url: 'https://gloriousanchor.com', network: 'Glorious Anchor International Network (GAIN)', contactEmail: 'info@example.org',
  firebase: { apiKey: 'AIzaTest', authDomain: 'demo.firebaseapp.com', projectId: 'demo', appId: '1:2:web:3', storageBucket: 'demo.appspot.com', extra: 'dropped' },
};

test('no members area until the Firebase project is named', () => {
  assert.equal(firebaseConfig({}), null);
  assert.equal(firebaseConfig({ firebase: { apiKey: 'x', authDomain: 'y' } }), null, 'an incomplete config is no config');
  assert.equal(renderMembersPage({ name: 'X', url: 'https://x.org' }), null);
  assert.equal(renderPrivacyPage({ name: 'X', url: 'https://x.org' }), null);
});

test('the config is passed to the page as it is, without unknown keys', () => {
  assert.deepEqual(firebaseConfig(site), { apiKey: 'AIzaTest', authDomain: 'demo.firebaseapp.com', projectId: 'demo', appId: '1:2:web:3', storageBucket: 'demo.appspot.com' });
  const html = renderMembersPage(site);
  const m = html.match(/window\.MEMBERS=(\{.*?\});<\/script>/);
  const data = JSON.parse(m[1]);
  assert.equal(data.config.projectId, 'demo');
  assert.equal(data.home, 'https://gloriousanchor.com/members/');
  assert.equal(data.emulator, undefined, 'the live page never points at a test service');
});

test('the members page is kept out of search and loads only our own scripts', () => {
  const html = renderMembersPage(site);
  assert.match(html, /<meta name="robots" content="noindex">/);
  const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['members.js']);
  assert.match(html, /Continue with Google/);
  assert.match(html, /Email me a sign-in link/);
  assert.match(html, /href="\.\.\/privacy\/"/);
});

test('a config value cannot break out of the script element', () => {
  const html = renderMembersPage({ ...site, firebase: { ...site.firebase, appId: '</script><script>alert(1)</script>' } });
  assert.equal((html.match(/<script/g) || []).length, 3);
});

test('the privacy notice says what is kept, who sees it and how to delete it', () => {
  const html = renderPrivacyPage(site);
  assert.match(html, /<h1>Privacy notice<\/h1>/);
  assert.match(html, /your position is sent over a secure connection to the map services/);
  assert.ok(!html.includes('id="updates"'), 'no newsletter is set for this site');
  assert.match(renderPrivacyPage({ ...site, newsletter: 'https://buttondown.com/x' }), /your WhatsApp number/);
  assert.match(html, /Google Firebase/);
  assert.match(html, /deletes your account and your profile/);
  assert.match(html, /mailto:info@example\.org/);
  assert.doesNotMatch(html, /noindex/);
});

test('the access rules accept exactly the roles and teams the form offers', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  const list = (after) => JSON.parse(rules.slice(rules.indexOf(after) + after.length).match(/\[[^\]]*\]/)[0].replaceAll("'", '"'));
  assert.deepEqual(list('d.role in '), ROLES);
  assert.deepEqual(list('d.teams.hasOnly('), TEAMS.map(([k]) => k));
  assert.deepEqual(APPROVAL_TEAMS, ['pastors', 'media']);
  assert.deepEqual(list('d.audience in '), ['all', ...APPROVAL_TEAMS], 'a link is for everyone or for one approval-only team');
  const approvals = rules.slice(rules.indexOf('function validApproval'));
  assert.deepEqual(JSON.parse(approvals.match(/d\.teams\.hasOnly\((\[[^\]]*\])/)[1].replaceAll("'", '"')), APPROVAL_TEAMS);
  assert.deepEqual(JSON.parse(approvals.match(/d\.declined\.hasOnly\((\[[^\]]*\])/)[1].replaceAll("'", '"')), APPROVAL_TEAMS);
});

test('the page offers the approval-only teams as audiences for a link, and says which teams need approval', () => {
  const html = renderMembersPage(site);
  assert.match(html, /<option value="all">Every member<\/option><option value="pastors">Only approved: Pastors and heads of ministry<\/option><option value="media">Only approved: Media team<\/option><\/select>/);
  assert.equal((html.match(/an administrator approves this/g) || []).length, 2);
  const data = JSON.parse(html.match(/window\.MEMBERS=(\{.*?\});<\/script>/)[1]);
  assert.deepEqual(data.teams.filter((t) => t.approval).map((t) => t.key), APPROVAL_TEAMS);
});

// ---- owner-side upkeep (scripts/lib/firebase-admin.js) ------------------------------------------------------------
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { serviceAccount, assertion, deployRules, adminEmails, syncAdmins } from '../scripts/lib/firebase-admin.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const sa = { type: 'service_account', project_id: 'demo', client_email: 'bot@demo.iam.gserviceaccount.com', private_key: keys.privateKey };
/** A stand-in for Google: answers from `routes` (first match wins) and records what was asked. */
const fakeGoogle = (routes) => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null });
    const [, answer] = routes.find(([test]) => test(url, init.method || 'GET')) || [null, { status: 500, json: {} }];
    return { ok: answer.status < 300, status: answer.status, json: async () => answer.json };
  };
  return { calls, fetchImpl };
};

test('the service account secret must be the whole key file', () => {
  assert.equal(serviceAccount(''), null);
  assert.equal(serviceAccount('not json'), null);
  assert.equal(serviceAccount(JSON.stringify({ apiKey: 'x', projectId: 'demo' })), null, 'the web config is not the key file');
  assert.equal(serviceAccount(`\n${JSON.stringify(sa)}\n`).project_id, 'demo');
});

test('the token request is signed with the key and expires in ten minutes', () => {
  const [head, body, sig] = assertion(sa, { now: 1_800_000_000_000 }).split('.');
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  assert.equal(claims.iss, sa.client_email);
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.exp - claims.iat, 600);
  assert.ok(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(keys.publicKey, Buffer.from(sig, 'base64url')));
});

test('publishing rules stores them, then points the database at them', async () => {
  const g = fakeGoogle([
    [(u, m) => u.endsWith('/rulesets') && m === 'POST', { status: 200, json: { name: 'projects/demo/rulesets/abc123' } }],
    [(u, m) => u.endsWith('/releases/cloud.firestore') && m === 'PATCH', { status: 404, json: {} }],
    [(u, m) => u.endsWith('/releases') && m === 'POST', { status: 200, json: {} }],
  ]);
  assert.equal(await deployRules(sa, 'rules text', { fetchImpl: g.fetchImpl, token: 't' }), 'abc123');
  assert.equal(g.calls[0].body.source.files[0].content, 'rules text');
  assert.deepEqual(g.calls[2].body, { name: 'projects/demo/releases/cloud.firestore', rulesetName: 'projects/demo/rulesets/abc123' }, 'first time: the release is created');
});

test('rules with a mistake in them change nothing', async () => {
  const g = fakeGoogle([[(u) => u.endsWith('/rulesets'), { status: 400, json: { error: { status: 'INVALID_ARGUMENT', message: 'Compilation error' } } }]]);
  await assert.rejects(deployRules(sa, 'broken', { fetchImpl: g.fetchImpl, token: 't' }), /Storing the rules failed \(400 INVALID_ARGUMENT\): Compilation error/);
  assert.equal(g.calls.length, 1, 'the database is never pointed at broken rules');
});

test('administrators become exactly the listed people, named by email', async () => {
  assert.deepEqual(adminEmails(' Owner@Example.org, second@example.org\nowner@example.org; nonsense '), ['owner@example.org', 'second@example.org']);
  const g = fakeGoogle([
    [(u, m) => u.includes('/admins?') && m === 'GET', { status: 200, json: { documents: [{ name: 'projects/demo/databases/(default)/documents/admins/old@example.org' }, { name: 'projects/demo/databases/(default)/documents/admins/second@example.org' }] } }],
    [(u) => u.includes('/admins/'), { status: 200, json: {} }],
  ]);
  const r = await syncAdmins(sa, ['owner@example.org', 'second@example.org'], { fetchImpl: g.fetchImpl, token: 't' });
  assert.deepEqual(r, { admins: 2, added: 1, removed: 1 });
  assert.deepEqual(g.calls.slice(1).map((c) => `${c.method} ${decodeURIComponent(c.url.split('/').pop())}`), ['PATCH owner@example.org', 'DELETE old@example.org']);
});

test('with the approval step switched off the page says nothing about approval', () => {
  const html = renderMembersPage({ ...site, membersApproval: false });
  assert.ok(!/approv/i.test(html.replace(/<script>window\.MEMBERS=[\s\S]*$/, '')), 'no mention of approval');
  assert.ok(!html.includes('id="mRequests"') && !html.includes('id="mApproved"'));
  assert.ok(html.includes('<input type="hidden" name="audience" value="all">'), 'every link is for every member');
  const data = JSON.parse(html.match(/window\.MEMBERS=(\{.*?\});<\/script>/s)[1]);
  assert.deepEqual(data.teams.filter((t) => t.approval), []);
  assert.equal(data.teams.length, TEAMS.length, 'members can still say which teams they are in');
  assert.ok(!/approv/i.test(renderPrivacyPage({ ...site, membersApproval: false })));
});

test('the Prayer Room appears only once the bridge has an address', async () => {
  const { prayerRoomBridge } = await import('../scripts/lib/members.js');
  for (const html of [renderMembersPage(site), renderMembersPage({ ...site, prayerRoom: {} }), renderMembersPage({ ...site, prayerRoom: { bridge: 'javascript:alert(1)' } }), renderMembersPage({ ...site, prayerRoom: { bridge: 'http://example.org' } })]) {
    assert.ok(!html.includes('id="mRoom"') && !html.includes('id="mAttendance"') && !html.includes('"room"'), 'no room without a proper https address');
  }
  assert.ok(!renderPrivacyPage(site).includes('Prayer Room'), 'and the privacy notice does not mention it yet');
  assert.match(renderPrivacyPage(site), /such as a record of attendance at prayer/);

  const on = { ...site, prayerRoom: { bridge: 'https://gain-prayer-room.example.workers.dev/' } };
  assert.equal(prayerRoomBridge(on), 'https://gain-prayer-room.example.workers.dev');
  const html = renderMembersPage(on);
  assert.ok(html.includes('id="mJoin"') && html.includes('Join the Prayer Room') && html.includes('id="mAttendance" hidden'));
  assert.ok(html.indexOf('id="mRoom"') < html.indexOf('<h2>Our groups</h2>'), 'the room comes before the group links');
  assert.match(html, /Zoom receives your name and email address, and we keep a record of when you come in and leave/);
  assert.equal(JSON.parse(html.match(/window\.MEMBERS=(\{.*?\});<\/script>/s)[1]).room.bridge, 'https://gain-prayer-room.example.workers.dev');
  assert.ok(!html.includes('members__preview') && !/id="mRoom"[^>]*hidden/.test(html), 'open to every member');
  const trial = renderMembersPage({ ...on, prayerRoom: { ...on.prayerRoom, preview: true } });
  assert.match(trial, /id="mRoom" hidden>/, 'while it is being tried out the card starts hidden');
  assert.match(trial, /only administrators see this card/);
  assert.equal(JSON.parse(trial.match(/window\.MEMBERS=(\{.*?\});<\/script>/s)[1]).room.preview, true);
  const privacy = renderPrivacyPage(on);
  assert.match(privacy, /id="prayer-room">If you join the Prayer Room/);
  assert.match(privacy, /we give Zoom your name and your email address/);
  assert.match(privacy, /Telephone numbers are not kept/);
  assert.ok(!/such as a record of attendance at prayer/.test(privacy));
});
