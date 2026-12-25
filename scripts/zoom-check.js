#!/usr/bin/env node
/**
 * A one-off look at the GAIN Zoom account, run by hand from the "Zoom check" workflow. It answers the questions
 * the Prayer Room design depends on: do the keys work, which permissions the access key has, what the account's
 * plan allows, and which kinds of meeting accept a personal join link (Zoom's "registration").
 *
 * The repository and its workflow logs are public, so this prints facts only: no names, email addresses, account
 * or meeting numbers, passcodes or join links. The test meetings it creates are deleted before it ends.
 */
const env = (k) => String(process.env[k] || '').trim();
const ACCOUNT = env('ZOOM_ACCOUNT_ID'); const ID = env('ZOOM_CLIENT_ID'); const SECRET = env('ZOOM_CLIENT_SECRET');
const API = 'https://api.zoom.us/v2';

/** Take anything that could identify a person, a meeting or the account out of a message before printing it. */
const safe = (s) => String(s ?? '').replace(/[\w.+-]+@[\w.-]+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]').replace(/\b\d{9,}\b/g, '[number]').replace(/\b[\w-]{20,}\b/g, '[id]').slice(0, 300);
const say = (line) => console.log(line);

if (!ACCOUNT || !ID || !SECRET) {
  say(`✗ Missing secret(s): ${[['ZOOM_ACCOUNT_ID', ACCOUNT], ['ZOOM_CLIENT_ID', ID], ['ZOOM_CLIENT_SECRET', SECRET]].filter((x) => !x[1]).map((x) => x[0]).join(', ')}`);
  process.exit(1);
}

let token = '';
async function call(method, path, body) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, ok: res.ok, data: data || {} };
}
const why = (r) => `${r.status}${r.data?.code ? ` code ${r.data.code}` : ''}: ${safe(r.data?.message)}`;

// 1. The keys.
const auth = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(ACCOUNT)}`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${ID}:${SECRET}`).toString('base64')}` } });
const authBody = await auth.json().catch(() => ({}));
if (!auth.ok || !authBody.access_token) {
  say(`✗ Zoom refused the keys (${auth.status}): ${safe(authBody.reason || authBody.error || authBody.message)}`);
  say('  Usual causes: the app is not activated yet, or a value was pasted into the wrong secret or with a stray space.');
  process.exit(1);
}
token = authBody.access_token;
const scopes = String(authBody.scope || '').split(/\s+/).filter(Boolean).sort();
say('✓ The keys work.');
say(`Permissions on the access key (${scopes.length}):`);
for (const s of scopes) say(`  ${s}`);
const WANT = ['meeting:read:meeting:admin', 'meeting:write:meeting:admin', 'meeting:update:meeting:admin', 'meeting:delete:meeting:admin', 'meeting:read:list_registrants:admin', 'meeting:write:registrant:admin', 'meeting:read:list_past_participants:admin', 'report:read:list_meeting_participants:admin', 'user:read:user:admin', 'user:read:list_users:admin', 'user:read:settings:admin'];
const missing = WANT.filter((s) => !scopes.includes(s));
say(missing.length ? `Missing permissions: ${missing.join(', ')}` : '✓ Every permission asked for is there.');

// 2. The account: how many logins, and what the hosting login is allowed.
const TYPE = { 1: 'Basic (free)', 2: 'Licensed (paid)', 3: 'On-prem', 4: 'No meetings licence', 99: 'None' };
let host = 'me';
const users = await call('GET', '/users?status=active&page_size=300');
if (users.ok) {
  const list = users.data.users || [];
  const by = {};
  for (const u of list) by[TYPE[u.type] || `type ${u.type}`] = (by[TYPE[u.type] || `type ${u.type}`] || 0) + 1;
  say(`Zoom logins on the account: ${list.length} (${Object.entries(by).map(([k, n]) => `${n} ${k}`).join(', ')})`);
} else say(`– Could not list the logins (${why(users)})`);
const me = await call('GET', '/users/me');
if (me.ok) say(`The login that owns the access key: ${TYPE[me.data.type] || `type ${me.data.type}`}; time zone ${me.data.timezone ? 'set' : 'not set'}`);
else {
  say(`– Could not read the owner's login (${why(me)})`);
  const owner = (users.data?.users || []).find((u) => u.type === 2) || (users.data?.users || [])[0];
  if (owner) host = owner.id;
}
const settings = await call('GET', `/users/${host}/settings`);
if (settings.ok) {
  const f = settings.data.feature || {}; const s = settings.data.schedule_meeting || {}; const m = settings.data.in_meeting || {}; const t = settings.data.telephony || {}; const a = settings.data.audio_conferencing || {};
  say(`Plan allowances for that login: up to ${f.meeting_capacity ?? '?'} people in a meeting; large-meeting add-on ${f.large_meeting ? `yes (${f.large_meeting_capacity})` : 'no'}; webinar ${f.webinar ? 'yes' : 'no'}; Zoom Phone ${f.zoom_phone ? 'yes' : 'no'}; concurrent meetings "${f.concurrent_meeting ?? 'not stated'}"`);
  say(`Settings: join before host ${s.join_before_host ? 'on' : 'off'}; waiting room ${m.waiting_room ? 'on' : 'off'}; passcode required ${s.require_password_for_scheduling_new_meetings ? 'yes' : 'no'}; sign-in required to join ${s.meeting_authentication ? 'yes' : 'no'}; breakout rooms ${m.breakout_room ? 'on' : 'off'}; co-host ${m.co_host ? 'on' : 'off'}; dial-in by phone ${(s.audio_type || '') === 'voip' ? 'off (computer audio only)' : `on (${s.audio_type || 'both'})`}; toll-free or call-out add-on ${a.toll_free_and_fee_based_toll_call?.enable || t.third_party_audio ? 'yes' : 'not seen'}`);
} else say(`– Could not read the settings (${why(settings)})`);

// 3. Which kinds of meeting accept a personal join link. Each test meeting is deleted afterwards.
const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 19) + 'Z';
const KINDS = [
  ['always-open room (no fixed time)', { type: 3 }],
  ['meeting scheduled for one date', { type: 2, start_time: tomorrow, duration: 60 }],
  ['daily meeting, 365 days', { type: 8, start_time: tomorrow, duration: 60, recurrence: { type: 1, repeat_interval: 1, end_times: 365 } }],
  ['daily meeting, 60 days', { type: 8, start_time: tomorrow, duration: 60, recurrence: { type: 1, repeat_interval: 1, end_times: 60 } }],
];
const base = { topic: 'Test, please ignore (deleted automatically)', timezone: 'UTC', settings: { approval_type: 0, registration_type: 1, registrants_confirmation_email: false, registrants_email_notification: false, join_before_host: true, jbh_time: 0, waiting_room: false, mute_upon_entry: true, email_notification: false } };
say('Personal join links (Zoom registration), by kind of meeting:');
for (const [label, extra] of KINDS) {
  const made = await call('POST', `/users/${host}/meetings`, { ...base, ...extra });
  if (!made.ok) { say(`  ✗ ${label}: could not create (${why(made)})`); continue; }
  const id = made.data.id;
  try {
    const got = made.data.settings || {};
    const notes = [`registration ${got.approval_type === 0 ? 'accepted' : `not kept (approval_type ${got.approval_type})`}`, `join before host ${got.join_before_host ? 'kept' : 'dropped'}`];
    if (made.data.occurrences) notes.push(`${made.data.occurrences.length} dates created`);
    if (made.data.registration_url) notes.push('has a sign-up page');
    const reg = await call('POST', `/meetings/${id}/registrants`, { email: 'prayer-room-test@example.com', first_name: 'Test', last_name: 'Member' });
    if (reg.ok && reg.data.join_url) {
      notes.push(`personal link issued${/[?&]tk=/.test(reg.data.join_url) ? ' (carries a personal token)' : ' (no personal token seen)'}`);
      const again = await call('POST', `/meetings/${id}/registrants`, { email: 'prayer-room-test@example.com', first_name: 'Test', last_name: 'Member' });
      notes.push(again.ok ? `asking twice for the same person ${again.data.registrant_id === reg.data.registrant_id ? 'returns the same registration' : 'makes a second registration'}` : `asking twice is refused (${why(again)})`);
    } else notes.push(`personal link refused (${why(reg)})`);
    say(`  ${reg.ok ? '✓' : '✗'} ${label}: ${notes.join('; ')}`);
  } finally {
    const gone = await call('DELETE', `/meetings/${id}?schedule_for_reminder=false`);
    if (!gone.ok && gone.status !== 204) say(`  ! ${label}: the test meeting could not be deleted (${why(gone)}). Delete "Test, please ignore" in Zoom by hand.`);
  }
}

// 3b. Whether a room with personal links can be kept going: moving its date forward must not cancel the links.
const days = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 19) + 'Z';
const LASTING = [
  ['one-date meeting set 300 days ahead, then moved to 330', { type: 2, start_time: days(300), duration: 60 }, { start_time: days(330), duration: 60 }],
  ['daily meeting for 60 days, then restarted 30 days later for another 60', { type: 8, start_time: days(1), duration: 60, recurrence: { type: 1, repeat_interval: 1, end_times: 60 } }, { start_time: days(31), duration: 60, recurrence: { type: 1, repeat_interval: 1, end_times: 60 } }],
  ['daily meeting for 90 days', { type: 8, start_time: days(1), duration: 60, recurrence: { type: 1, repeat_interval: 1, end_times: 90 } }, null],
];
say('Keeping a room with personal links going:');
for (const [label, extra, change] of LASTING) {
  const made = await call('POST', `/users/${host}/meetings`, { ...base, ...extra });
  if (!made.ok) { say(`  ✗ ${label}: could not create (${why(made)})`); continue; }
  const id = made.data.id;
  try {
    const notes = [];
    if (made.data.occurrences) notes.push(`${made.data.occurrences.length} dates created`);
    const reg = await call('POST', `/meetings/${id}/registrants`, { email: 'prayer-room-test@example.com', first_name: 'Test', last_name: 'Member' });
    if (!reg.ok) { say(`  ✗ ${label}: personal link refused (${why(reg)})`); continue; }
    if (change) {
      const moved = await call('PATCH', `/meetings/${id}`, change);
      notes.push(moved.status === 204 ? 'date moved' : `date not moved (${why(moved)})`);
      const after = await call('GET', `/meetings/${id}/registrants?status=approved&page_size=30`);
      const mine = (after.data.registrants || []).find((r) => r.id === reg.data.registrant_id || r.id === reg.data.id);
      notes.push(after.ok ? `registrations afterwards: ${(after.data.registrants || []).length}` : `could not list registrations (${why(after)})`);
      notes.push(mine ? `the personal link is ${mine.join_url === reg.data.join_url ? 'unchanged' : 'different'}` : 'the registration is gone');
      const now = await call('GET', `/meetings/${id}`);
      if (now.ok) notes.push(`still takes registration: ${now.data.settings?.approval_type === 0 ? 'yes' : 'no'}${now.data.occurrences ? `; ${now.data.occurrences.length} dates now` : ''}`);
    }
    say(`  ✓ ${label}: ${notes.join('; ')}`);
  } finally {
    const gone = await call('DELETE', `/meetings/${id}?schedule_for_reminder=false`);
    if (!gone.ok && gone.status !== 204) say(`  ! ${label}: the test meeting could not be deleted (${why(gone)}). Delete "Test, please ignore" in Zoom by hand.`);
  }
}

// 4. Whether attendance can be read back afterwards.
const report = await call('GET', '/report/meetings/0/participants');
say(`Attendance report: ${[400, 404].includes(report.status) && !/scope/i.test(report.data?.message || '') ? 'reachable (no such meeting, as expected)' : report.ok ? 'reachable' : `not reachable (${why(report)})`}`);
say('Done. Every test meeting was deleted unless a line above says otherwise.');
