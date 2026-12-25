#!/usr/bin/env node
/**
 * Can a member's personal Prayer Room link be switched off and on again? A one-off check on the real Zoom account,
 * run by hand from the "Zoom link test" workflow. It makes a short-lived test meeting, registers the address in the
 * ZOOM_TEST_EMAIL secret, tries each way of withdrawing and restoring the registration, and deletes the meeting.
 * This repository and its logs are public: nothing printed names a person, a meeting or a link.
 */
const env = (k) => String(process.env[k] || '').trim();
const ACCOUNT = env('ZOOM_ACCOUNT_ID'); const ID = env('ZOOM_CLIENT_ID'); const SECRET = env('ZOOM_CLIENT_SECRET'); const EMAIL = env('ZOOM_TEST_EMAIL');
const API = 'https://api.zoom.us/v2';
const say = (line) => console.log(line);
const safe = (s) => String(s ?? '').replace(/[\w.+-]+@[\w.-]+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]').replace(/\b\d{9,}\b/g, '[number]').replace(/\b[\w-]{20,}\b/g, '[id]').slice(0, 300);
if (!ACCOUNT || !ID || !SECRET || !EMAIL) { say('✗ The Zoom secrets or the test address are missing.'); process.exit(1); }

const auth = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(ACCOUNT)}`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${ID}:${SECRET}`).toString('base64')}` } });
const token = (await auth.json().catch(() => ({}))).access_token;
if (!token) { say(`✗ Zoom refused the keys (${auth.status}).`); process.exit(1); }
async function call(method, path, body) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, ok: res.ok, data: data || {} };
}
const why = (r) => `${r.status}${r.data?.code ? ` code ${r.data.code}` : ''}${r.data?.message ? `: ${safe(r.data.message)}` : ''}`;
const scopes = (r) => (String(r.data?.message || '').match(/\[([^\]]+)\]/) || [])[1] || '';

const start = new Date(Date.now() + 864e5); start.setUTCHours(3, 0, 0, 0);
const made = await call('POST', '/users/me/meetings', {
  topic: 'GAIN link test (delete me)', type: 8, start_time: `${start.toISOString().slice(0, 19)}Z`, duration: 30, timezone: 'UTC', recurrence: { type: 1, repeat_interval: 1, end_times: 3 },
  settings: { approval_type: 1 /* nobody is let in until we approve them */, registration_type: 1, registrants_confirmation_email: false, registrants_email_notification: false, email_notification: false, join_before_host: true, waiting_room: false },
});
if (!made.ok) { say(`✗ Could not create the test meeting (${why(made)}).`); process.exit(1); }
const id = made.data.id;
const where = async (rid) => {
  for (const status of ['approved', 'denied', 'pending']) {
    const r = await call('GET', `/meetings/${id}/registrants?status=${status}&page_size=100`);
    if ((r.data.registrants || []).some((x) => x.id === rid)) return status;
  }
  return 'gone';
};
const add = () => call('POST', `/meetings/${id}/registrants`, { email: EMAIL, first_name: 'Link', last_name: 'Test' });
try {
  if (process.argv[2] === 'names') {
    // Which names does Zoom accept for a registration? (It allows three asks a day for one address in one meeting.)
    const detail = (r) => `${r.status}${r.data?.code ? ` code ${r.data.code}` : ''}: ${safe(r.data?.message)}${(r.data?.errors || []).map((e) => ` [${safe(e.field)}: ${safe(e.message)}]`).join('')}`;
    for (const [label, body] of [['a one-word name, no last name sent', { first_name: 'Efua' }], ['a one-word name, empty last name', { first_name: 'Efua', last_name: '' }], ['a one-word name, last name a full stop', { first_name: 'Efua', last_name: '.' }]]) {
      const r = await call('POST', `/meetings/${id}/registrants`, { email: EMAIL, ...body });
      say(`Registering with ${label}: ${r.ok ? 'accepted' : `refused (${detail(r)})`}.`);
    }
    throw new Error('names only: stopping here');
  }
  // What does Zoom answer when the room's own host asks for a link, in a room that needs approval?
  const me = await call('GET', '/users/me');
  const asHost = await call('POST', `/meetings/${id}/registrants`, { email: me.data.email, first_name: 'Host', last_name: 'Test' });
  say(`The host asking for a link: ${asHost.ok ? `ACCEPTED (status ${asHost.status}); a link ${asHost.data.join_url ? 'came back' : 'did not come back'}` : `refused (${why(asHost)})`}.`);
  const first = await add();
  if (!first.ok) throw new Error(`could not register the test address (${why(first)})`);
  const rid = first.data.registrant_id; const url = first.data.join_url;
  say(`✓ Registered in a meeting that needs our approval: Zoom lists it as ${await where(rid)}; a link ${url ? 'came back with the registration' : 'did NOT come back with the registration'}.`);
  const shown = await call('GET', `/meetings/${id}`);
  say(`  the meeting's approval setting reads ${shown.data?.settings?.approval_type}; a public sign-up page ${shown.data?.registration_url ? 'exists' : 'is not listed'}.`);

  say('Switching a link off and on by changing the registration\'s status:');
  for (const action of ['deny', 'approve', 'cancel']) {
    const r = await call('PUT', `/meetings/${id}/registrants/status`, { action, registrants: [{ id: rid }] } /* by registration id alone, as the bridge does */);
    say(`  ${action}: ${r.ok ? 'accepted' : `refused (${why(r)})${scopes(r) ? ` — needs permission ${scopes(r)}` : ''}`}; Zoom now lists it as ${await where(rid)}.`);
    if (action === 'approve' && r.ok) {
      const again = await add();
      say(`  after approve, asking for the link again gives ${again.ok ? (again.data.join_url === url ? 'THE SAME link' : 'a different link') : `an error (${why(again)})`}.`);
      const listed = await call('GET', `/meetings/${id}/registrants?status=approved&page_size=100`);
      const row = (listed.data.registrants || []).find((x) => x.id === rid);
      say(`  Zoom's list of approved registrations ${row?.join_url ? `gives the link${url ? (row.join_url === url ? ' (the same one)' : ' (a different one)') : ''}` : 'does not give the link'}.`);
    }
  }
  const back = await add();
  say(`  after cancel, registering again: ${back.ok ? `${back.data.registrant_id === rid ? 'same registration' : 'a NEW registration'}, ${back.data.join_url === url ? 'THE SAME link' : 'a NEW link'}; listed as ${await where(back.data.registrant_id)}` : `refused (${why(back)})`}.`);

  // How many times will Zoom let one registration be switched off and on? Go on until it refuses, and say why.
  let turns = 0; let stop = null;
  for (let i = 0; i < 60 && !stop; i++) {
    const r = await call('PUT', `/meetings/${id}/registrants/status`, { action: i % 2 ? 'approve' : 'deny', registrants: [{ id: rid }] });
    if (r.ok) turns++; else stop = r;
    await new Promise((done) => setTimeout(done, 1500));
  }
  say(`Switching one registration off and on, one change every second and a half: ${turns} change(s) accepted${stop ? `, then refused (${stop.status}${stop.data?.code ? ` code ${stop.data.code}` : ''}: ${String(stop.data?.message || '').replace(/[\w.+-]+@[\w.-]+/g, '[email]').slice(0, 260)})` : ' and never refused'}.`);
  // Known from the first run: Zoom allows only 3 "add registrant" requests a day for one address in one meeting,
  // so a link cannot be replaced on every visit. Deleting is still needed when a member deletes their account.
  const del = await call('DELETE', `/meetings/${id}/registrants/${encodeURIComponent(back.ok ? back.data.registrant_id : rid)}`);
  say(`Deleting the registration: ${del.ok ? `accepted; Zoom now lists it as ${await where(rid)}` : `refused (${why(del)})`}.`);
} catch (e) {
  say(`✗ ${safe(e.message)}`);
} finally {
  const gone = await call('DELETE', `/meetings/${id}?schedule_for_reminder=false`);
  say(gone.ok ? '✓ The test meeting is deleted.' : `✗ The test meeting could NOT be deleted (${why(gone)}): delete "GAIN link test (delete me)" by hand in Zoom.`);
}
