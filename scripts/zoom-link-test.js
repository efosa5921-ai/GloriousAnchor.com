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
  settings: { approval_type: 0, registration_type: 1, registrants_confirmation_email: false, registrants_email_notification: false, email_notification: false, join_before_host: true, waiting_room: false },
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
  const first = await add();
  if (!first.ok) throw new Error(`could not register the test address (${why(first)})`);
  const rid = first.data.registrant_id; const url = first.data.join_url;
  say(`✓ Registered: Zoom lists it as ${await where(rid)}.`);

  say('Switching a link off and on by changing the registration\'s status:');
  for (const action of ['deny', 'approve', 'cancel']) {
    const r = await call('PUT', `/meetings/${id}/registrants/status`, { action, registrants: [{ id: rid, email: EMAIL }] });
    say(`  ${action}: ${r.ok ? 'accepted' : `refused (${why(r)})${scopes(r) ? ` — needs permission ${scopes(r)}` : ''}`}; Zoom now lists it as ${await where(rid)}.`);
    if (action === 'approve' && r.ok) {
      const again = await add();
      say(`  after approve, asking for the link again gives ${again.ok ? (again.data.join_url === url ? 'THE SAME link' : 'a different link') : `an error (${why(again)})`}.`);
    }
  }
  const back = await add();
  say(`  after cancel, registering again: ${back.ok ? `${back.data.registrant_id === rid ? 'same registration' : 'a NEW registration'}, ${back.data.join_url === url ? 'THE SAME link' : 'a NEW link'}; listed as ${await where(back.data.registrant_id)}` : `refused (${why(back)})`}.`);

  say('Replacing a link by deleting the registration and registering again, six times:');
  let last = back.ok ? back.data : first.data; const seen = new Set([url, last.join_url]);
  for (let i = 1; i <= 6; i++) {
    const del = await call('DELETE', `/meetings/${id}/registrants/${encodeURIComponent(last.registrant_id)}`);
    if (!del.ok) { say(`  ${i}. delete refused (${why(del)})${scopes(del) ? ` — needs permission ${scopes(del)}` : ''}`); break; }
    const re = await add();
    if (!re.ok) { say(`  ${i}. deleted, but registering again was refused (${why(re)})`); break; }
    say(`  ${i}. deleted and registered again: ${re.data.registrant_id === last.registrant_id ? 'same registration' : 'new registration'}, ${seen.has(re.data.join_url) ? 'A LINK SEEN BEFORE' : 'a new link'}.`);
    seen.add(re.data.join_url); last = re.data;
  }
} catch (e) {
  say(`✗ ${safe(e.message)}`);
} finally {
  const gone = await call('DELETE', `/meetings/${id}?schedule_for_reminder=false`);
  say(gone.ok ? '✓ The test meeting is deleted.' : `✗ The test meeting could NOT be deleted (${why(gone)}): delete "GAIN link test (delete me)" by hand in Zoom.`);
}
