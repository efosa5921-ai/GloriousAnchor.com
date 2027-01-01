#!/usr/bin/env node
/**
 * Gets the Prayer Room bridge ready to deploy, for .github/workflows/bridge.yml:
 *   1. makes sure the bridge's own Firebase account exists, and prints its account id (firestore.rules names it);
 *   2. writes the Worker's secrets to bridge/.secrets.json on the runner, for `wrangler secret bulk`.
 * The account's password is never stored: it is worked out from the Zoom secrets each time, so only someone who
 * already holds those can sign in as the bridge. Nothing secret is printed.
 */
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const env = (k) => String(process.env[k] || '').trim();
const out = async (k, v) => { if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };
const toml = await readFile(new URL('../bridge/wrangler.toml', import.meta.url), 'utf8');
const setting = (k) => (toml.match(new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm')) || [])[1] || '';
const KEY = setting('FIREBASE_API_KEY'); const EMAIL = setting('BRIDGE_EMAIL'); const ORIGIN = setting('SITE_ORIGINS').split(',')[0];

const zoom = ['ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET'];
if (zoom.some((k) => !env(k))) { console.log(`The Zoom secrets are not all set (${zoom.filter((k) => !env(k)).join(', ')}), so there is nothing to do yet.`); await out('ready', 'false'); process.exit(0); }
const password = createHash('sha256').update(`gain-prayer-room-bridge:${env('ZOOM_ACCOUNT_ID')}:${env('ZOOM_CLIENT_SECRET')}`).digest('base64url');

async function identity(action, body) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${encodeURIComponent(KEY)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${ORIGIN}/` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data, why: String(data?.error?.message || res.status) };
}
let account = await identity('signInWithPassword', { email: EMAIL, password, returnSecureToken: true });
if (!account.ok) {
  const made = await identity('signUp', { email: EMAIL, password, returnSecureToken: true });
  if (made.ok) { account = made; console.log('✓ Created the bridge account.'); } else {
    console.log(`✗ Could not sign in as the bridge account (${account.why.split(' ')[0]}) or create it (${made.why.split(' ')[0]}).`);
    if (/EMAIL_EXISTS/.test(made.why)) console.log('  An account with the bridge address exists with a different password, which happens when the Zoom secrets change. Delete that user in Firebase (Authentication, Users) and run this again.');
    process.exit(1);
  }
} else console.log('✓ The bridge account signs in.');
console.log(`Bridge account id (for firestore.rules): ${account.data.localId}`);

// Can the bridge reach its own records? If not, the rules in the repository have not been published in Firebase yet.
{
  const project = setting('FIREBASE_PROJECT');
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  if (!rules.includes(`'${account.data.localId}'`)) console.log('✗ firestore.rules in the repository does not name this account id.');
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/bridge/room`, { headers: { Authorization: `Bearer ${account.data.idToken}` } });
  if (res.status === 200) console.log('✓ The access rules are published, and the room is recorded.');
  else if (res.status === 404) console.log('✓ The access rules are published. No room has been created yet.');
  else if (res.status === 403) console.log('✗ The access rules are NOT published yet: Firebase refuses the bridge its own records.');
  else console.log(`? Firebase answered ${res.status} when the bridge asked for its records.`);

  const altar = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/altar/book`, { headers: { Authorization: `Bearer ${account.data.idToken}` } });
  if (altar.status === 403) console.log('✗ The prayer altar\'s access rules are NOT published yet (firestore.rules, Firebase console, Firestore, Rules).');
  else if (altar.status === 404) console.log('✓ The prayer altar\'s access rules are published. Nobody has used it yet.');
  else if (altar.ok) {
    let b = {}; try { b = JSON.parse((await altar.json()).fields.json.stringValue); } catch { console.log('✗ The altar\'s timetable could not be read.'); }
    const led = Object.values(b.slots || {}).filter((s) => s.leader).length; const people = Object.values(b.people || {});
    console.log(`✓ Prayer altar: ${b.open ? 'open to members' : 'administrators only'}; watches of ${b.length} hour(s), ${led} of ${168 / b.length} with a leader; ${people.filter((p) => p.slots.length).length} member(s) on a watch; ${(b.out || []).length} message(s) waiting to be sent.`);
  } else console.log(`? Firebase answered ${altar.status} when the bridge asked for the prayer altar.`);

  // What the room has recorded so far today: numbers only, never names (this log is public).
  if (res.ok) {
    const docs = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
    const auth = { Authorization: `Bearer ${account.data.idToken}`, 'Content-Type': 'application/json' };
    const state = await (await fetch(`${docs}/room/state`, { headers: auth })).json().catch(() => ({}));
    const f = state.fields || {};
    console.log(f.updatedAt ? `Room: ${f.open?.booleanValue ? 'open' : 'closed'}, ${f.count?.integerValue || 0} in the room; last message from Zoom or upkeep at ${f.updatedAt.timestampValue}.` : 'Room: nothing recorded yet (no message from Zoom so far).');
    // Who is registered for the room in Zoom: facts only, never a name or an address.
    try {
      const roomDoc = await res.json();
      const meetingId = roomDoc.fields?.meetingId?.stringValue;
      const tok = await (await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(env('ZOOM_ACCOUNT_ID'))}`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${env('ZOOM_CLIENT_ID')}:${env('ZOOM_CLIENT_SECRET')}`).toString('base64')}` } })).json();
      const z = async (path) => (await fetch(`https://api.zoom.us/v2${path}`, { headers: { Authorization: `Bearer ${tok.access_token}` } })).json().catch(() => ({}));
      const host = await z('/users/me');
      const meeting = await z(`/meetings/${meetingId}`);
      console.log(`The room in Zoom: ${meeting.settings?.approval_type === 1 ? 'nobody gets in until approved (as it should be)' : `approval setting reads ${meeting.settings?.approval_type} (should be 1: upkeep sets it within 10 minutes)`}.`);
      const reg = await z(`/meetings/${meetingId}/registrants?status=approved&page_size=300`);
      const list = [];
      for (const status of ['approved', 'pending', 'denied']) {
        const r = status === 'approved' ? reg : await z(`/meetings/${meetingId}/registrants?status=${status}&page_size=300`);
        for (const x of r.registrants || []) list.push({ ...x, status });
      }
      const n = (st) => list.filter((x) => x.status === st).length;
      console.log(`Zoom registrations for the room: ${n('approved')} switched on now, ${n('denied')} switched off, ${n('pending')} waiting (never approved).`);
      const hostEmail = String(host.email || '').toLowerCase();
      // Zoom's own list of who was in each of today's sittings of the room, beside what the bridge recorded.
      const today = new Date().toISOString().slice(0, 10);
      const aq = await (await fetch(`${docs}:runQuery`, { method: 'POST', headers: auth, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'attendance' }], where: { fieldFilter: { field: { fieldPath: 'day' }, op: 'EQUAL', value: { stringValue: today } } } } }) })).json().catch(() => []);
      const ours = (Array.isArray(aq) ? aq : []).filter((r) => r.document).map((r) => r.document.fields).sort((a, b) => String(a.joinAt?.timestampValue).localeCompare(String(b.joinAt?.timestampValue)));
      const hostName = `${host.first_name || ''} ${host.last_name || ''}`.trim().toLowerCase();
      const describe = (name) => (/@/.test(name) ? 'name LOOKS LIKE AN EMAIL ADDRESS' : String(name).trim().toLowerCase() === hostName || String(name).trim().toLowerCase() === String(host.display_name || '').toLowerCase() ? 'name is the HOST ACCOUNT\'s name' : 'another name');
      for (const uuid of [...new Set(ours.map((a) => a.meetingUuid?.stringValue).filter(Boolean))]) {
        const mine = ours.filter((a) => a.meetingUuid?.stringValue === uuid);
        console.log(`Sitting from ${mine[0].joinAt?.timestampValue?.slice(11, 16)}:`);
        for (const a of mine) console.log(`  bridge: ${a.guest?.booleanValue === false ? 'member' : 'guest'}; ${describe(a.name?.stringValue || '')}; in ${a.joinAt?.timestampValue?.slice(11, 19)}`);
        const past = await z(`/past_meetings/${encodeURIComponent(encodeURIComponent(uuid))}/participants?page_size=300`);
        if (past.code) { console.log(`  Zoom's list: not available (code ${past.code})`); continue; }
        for (const q of past.participants || []) {
          const e = String(q.user_email || '').toLowerCase();
          console.log(`  Zoom:   ${q.registrant_id ? (list.some((r) => r.id === q.registrant_id) ? 'came in on a member\'s personal link' : 'has a registration we do not know') : 'NO registration attached'}; ${e ? (e === hostEmail ? 'address is the HOST login' : list.some((r) => String(r.email).toLowerCase() === e) ? 'address is the registered member\'s' : 'another address') : 'no address'}; ${describe(q.name || '')}; in ${String(q.join_time || '').slice(11, 19)}, ${Number(q.duration || 0)} s`);
        }
      }
      const links = await (await fetch(`${docs}/roomLinks?pageSize=50`, { headers: auth })).json().catch(() => ({}));
      console.log(`Personal links kept by the bridge: ${(links.documents || []).length}, of which switched on now: ${(links.documents || []).filter((d) => d.fields?.active?.booleanValue === true).length}.`);
      const utc = new Date().toISOString().slice(0, 10);
      for (const d of links.documents || []) console.log(`  - a link: ${d.fields?.active?.booleanValue === true ? `on until ${String(d.fields?.activeUntil?.timestampValue || '?').slice(0, 16)}Z` : 'off'}; changes used today (of Zoom's 10): ${d.fields?.changeDay?.stringValue === utc ? d.fields?.changes?.integerValue || 0 : 0}`);
    } catch (e) { console.log(`? Could not read the room's registrations: ${String(e?.message || e).slice(0, 120)}`); }
    const seen = await (await fetch(`${docs}/bridge/seen`, { headers: auth })).json().catch(() => ({}));
    const kinds = Object.keys(seen.fields || {}).filter((k) => !/_result$|_error$|_error_at$/.test(k)).sort();
    if (!kinds.length) console.log('Messages from Zoom about the room: none noted yet.');
    for (const k of kinds) console.log(`Zoom message ${k}: last at ${seen.fields[k].timestampValue}, ${seen.fields[`${k}_result`]?.stringValue || '?'}`);
    for (const k of Object.keys(seen.fields || {}).filter((x) => x.endsWith('_error')).sort()) console.log(`Last failure of ${k.replace(/_error$/, '')}: at ${seen.fields[`${k}_at`]?.timestampValue || '?'}: ${seen.fields[k].stringValue}`);
    const day = new Date().toISOString().slice(0, 10);
    const q = await (await fetch(`${docs}:runQuery`, { method: 'POST', headers: auth, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'attendance' }], where: { fieldFilter: { field: { fieldPath: 'day' }, op: 'EQUAL', value: { stringValue: day } } } } }) })).json().catch(() => []);
    const rows = (Array.isArray(q) ? q : []).filter((r) => r.document).map((r) => r.document.fields);
    const members = rows.filter((r) => r.guest?.booleanValue === false).length;
    console.log(`Attendance today (UTC): ${rows.length} visit(s): ${members} by signed-in members, ${rows.length - members} by guests; ${rows.filter((r) => r.open?.booleanValue).length} still in the room.`);
    for (const r of rows) console.log(`  - ${r.guest?.booleanValue === false ? 'member' : 'guest'}, in ${r.joinAt?.timestampValue?.slice(11, 16) || '?'}, ${r.open?.booleanValue ? 'still in the room' : `out ${r.leaveAt?.timestampValue?.slice(11, 16) || '?'} (${Math.round(Number(r.seconds?.integerValue || 0) / 60)} min)`}`);
  }
}

const secrets = { BRIDGE_PASSWORD: password };
for (const k of [...zoom, 'ZOOM_WEBHOOK_SECRET', 'RESEND_API_KEY']) if (env(k)) secrets[k] = env(k);
if (!env('ZOOM_WEBHOOK_SECRET')) console.log('– ZOOM_WEBHOOK_SECRET is not set yet: the bridge can hand out links, but will not accept attendance messages from Zoom.');
console.log(env('RESEND_API_KEY') ? '✓ RESEND_API_KEY is set: reminders go out by email too.' : '– RESEND_API_KEY is not set yet: no reminders by email.');
const cloud = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'];
for (const k of cloud) console.log(`${env(k) ? '✓' : '✗'} ${k} is ${env(k) ? 'set' : 'not set'}.`);
if (env('CLOUDFLARE_ACCOUNT_ID') && !/^[0-9a-f]{32}$/.test(env('CLOUDFLARE_ACCOUNT_ID'))) console.log('  CLOUDFLARE_ACCOUNT_ID does not look like an account id (32 letters a to f and digits): it may hold something else.');
if (cloud.some((k) => !env(k))) { console.log('The Cloudflare secrets are not both set, so the bridge is not deployed.'); await out('ready', 'false'); process.exit(0); }
await writeFile(new URL('../bridge/.secrets.json', import.meta.url), JSON.stringify(secrets));
await out('ready', 'true');
console.log('Ready to deploy.');
