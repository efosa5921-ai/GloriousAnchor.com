#!/usr/bin/env node
/**
 * A join test for the Prayer Room design, run by hand from the "Zoom room test" workflow:
 *   open    creates a test room that takes personal join links, and has Zoom email one to the address in the
 *           ZOOM_TEST_EMAIL secret (Zoom refuses the host's own address);
 *   report  says what Zoom recorded about who joined, in facts only;
 *   diagnose  looks for the reason Zoom's email with the link did not arrive (settings and registration state);
 *   close   deletes the test room.
 * The room's number is kept between runs in .zoom-room-test.enc, encrypted with a key made from the Zoom secret,
 * because this repository and its logs are public. Nothing printed names a person, a meeting or a link.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { resolveMx } from 'node:dns/promises';

const env = (k) => String(process.env[k] || '').trim();
const ACCOUNT = env('ZOOM_ACCOUNT_ID'); const ID = env('ZOOM_CLIENT_ID'); const SECRET = env('ZOOM_CLIENT_SECRET');
const MODE = process.argv[2] || 'report';
const STATE = '.zoom-room-test.enc';
const API = 'https://api.zoom.us/v2';
const say = (line) => console.log(line);
const safe = (s) => String(s ?? '').replace(/[\w.+-]+@[\w.-]+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]').replace(/\b\d{9,}\b/g, '[number]').replace(/\b[\w-]{20,}\b/g, '[id]').slice(0, 300);
if (!ACCOUNT || !ID || !SECRET) { say('✗ The Zoom secrets are missing.'); process.exit(1); }

const key = createHash('sha256').update(`${SECRET}:room-test`).digest();
const seal = (obj) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); };
const open = (text) => { const raw = Buffer.from(text, 'base64'); const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12)); d.setAuthTag(raw.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')); };
const load = async () => { try { return open((await readFile(STATE, 'utf8')).trim()); } catch { return null; } };

const auth = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(ACCOUNT)}`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${ID}:${SECRET}`).toString('base64')}` } });
const token = (await auth.json().catch(() => ({}))).access_token;
if (!token) { say(`✗ Zoom refused the keys (${auth.status}).`); process.exit(1); }
async function call(method, path, body) {
  const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, ok: res.ok, data: data || {} };
}
const why = (r) => `${r.status}${r.data?.code ? ` code ${r.data.code}` : ''}: ${safe(r.data?.message)}`;

if (MODE === 'open') {
  if (await load()) { say('A test room already exists. Run "report" or "close".'); process.exit(0); }
  // Zoom will not give the room's own host a personal link, so the test needs another address. It is read from a
  // secret because this repository's logs are public.
  const email = env('ZOOM_TEST_EMAIL');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say('✗ Add a repository secret named ZOOM_TEST_EMAIL holding the email address to send the test link to (not the Zoom host\'s own address).'); process.exit(1); }
  // Scheduled for noon UTC from tomorrow, so that joining today also tests joining outside the scheduled hour.
  const start = new Date(Date.now() + 864e5); start.setUTCHours(12, 0, 0, 0);
  // registrants_email_notification stays on: with it off, Zoom is reported not to send the registrant's own
  // confirmation either (first attempt, 25 Dec 2026: registration approved, no email).
  const made = await call('POST', '/users/me/meetings', {
    topic: 'GAIN Prayer Room (test)', type: 8, start_time: start.toISOString().slice(0, 19) + 'Z', duration: 60, timezone: 'UTC',
    recurrence: { type: 1, repeat_interval: 1, end_times: 60 },
    settings: { approval_type: 0, registration_type: 1, registrants_confirmation_email: true, registrants_email_notification: true, email_notification: false, join_before_host: true, jbh_time: 0, waiting_room: false, mute_upon_entry: true, meeting_authentication: false },
  });
  if (!made.ok) { say(`✗ Could not create the test room (${why(made)})`); process.exit(1); }
  const reg = await call('POST', `/meetings/${made.data.id}/registrants`, { email, first_name: 'GAIN', last_name: 'Test Member' });
  if (!reg.ok || !reg.data.join_url) {
    await call('DELETE', `/meetings/${made.data.id}?schedule_for_reminder=false`);
    say(`✗ Could not issue the personal link (${why(reg)}); the test room was deleted.`); process.exit(1);
  }
  await writeFile(STATE, seal({ id: made.data.id, registrant: reg.data.registrant_id, at: new Date().toISOString() }));
  say('✓ Test room created; Zoom is emailing a personal join link to the test address.');
  say(`  Settings Zoom kept: personal links ${made.data.settings?.approval_type === 0 ? 'on' : 'OFF'}; join before host ${made.data.settings?.join_before_host ? 'on' : 'OFF'}; waiting room ${made.data.settings?.waiting_room ? 'ON' : 'off'}; ${(made.data.occurrences || []).length} dates.`);
} else {
  const state = await load();
  if (!state) { say('There is no test room. Run "open" first.'); process.exit(MODE === 'close' ? 0 : 1); }
  if (MODE === 'diagnose') {
    // Why did Zoom's confirmation email not arrive? Everything that can be seen from the Zoom side, in facts only.
    const m = await call('GET', `/meetings/${state.id}`);
    if (!m.ok) { say(`✗ Could not read the test room (${why(m)})`); process.exit(1); }
    const st = m.data.settings || {};
    say(`Room: type ${m.data.type}; status ${m.data.status}; created ${Math.round((Date.now() - new Date(m.data.created_at)) / 60000)} min ago`);
    say(`Room settings Zoom holds: email registrants a confirmation = ${st.registrants_confirmation_email}; email the host on each registration = ${st.registrants_email_notification}; registration = ${st.approval_type === 0 ? 'automatic approval' : st.approval_type === 1 ? 'manual approval' : 'off'}; registration type ${st.registration_type}; close registration after the date = ${st.close_registration}; host email notifications = ${st.email_notification}`);
    for (const status of ['approved', 'pending', 'denied']) {
      const r = await call('GET', `/meetings/${state.id}/registrants?status=${status}&page_size=30`);
      if (!r.ok) { say(`Registrations ${status}: could not list (${why(r)})`); continue; }
      const list = r.data.registrants || [];
      const mine = list.find((x) => x.id === state.registrant);
      say(`Registrations ${status}: ${list.length}${mine ? `; ours is here: status "${mine.status}", registered ${Math.round((Date.now() - new Date(mine.create_time)) / 60000)} min ago, has a personal link: ${mine.join_url ? 'yes' : 'no'}, address matches the secret: ${String(mine.email || '').toLowerCase() === env('ZOOM_TEST_EMAIL').toLowerCase() ? 'yes' : 'NO'}` : ''}`);
    }
    const addr = env('ZOOM_TEST_EMAIL');
    say(`The test address: well formed = ${/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)}; contains capital letters = ${/[A-Z]/.test(addr)}; contains characters outside letters, digits, dot, dash, underscore, plus = ${/[^A-Za-z0-9._+@-]/.test(addr)}`);
    try { const mx = await resolveMx(addr.split('@')[1]); say(`Its mail domain accepts mail: ${mx.length ? `yes (${mx.length} mail servers)` : 'NO mail servers listed'}`); } catch (e) { say(`Its mail domain accepts mail: NO (${safe(e.code || e.message)}), which usually means a typing mistake after the @`); }
    const us = await call('GET', '/users/me/settings');
    if (us.ok) say(`The host login's email notification settings: ${JSON.stringify(us.data.email_notification || {})}`);
    process.exit(0);
  }
  if (MODE === 'close') {
    const gone = await call('DELETE', `/meetings/${state.id}?schedule_for_reminder=false`);
    say(gone.status === 204 || gone.status === 404 ? '✓ The test room is deleted.' : `✗ Could not delete the test room (${why(gone)})`);
    await writeFile(STATE, '');
  } else {
    const now = await call('GET', `/meetings/${state.id}`);
    say(now.ok ? `The test room is ${now.data.status === 'started' ? 'OPEN right now (someone is in it)' : 'not in use right now'}.` : `Could not read the test room (${why(now)})`);
    const mins = (a, b) => Math.round((new Date(b) - new Date(a)) / 6000) / 10;
    for (const [label, path] of [['Zoom\'s attendance report', `/report/meetings/${state.id}/participants?page_size=300`], ['Zoom\'s list of past participants', `/past_meetings/${state.id}/participants?page_size=300`]]) {
      const r = await call('GET', path);
      if (!r.ok) { say(`${label}: nothing yet (${why(r)})`); continue; }
      const list = r.data.participants || [];
      say(`${label}: ${list.length} ${list.length === 1 ? 'entry' : 'entries'}`);
      list.forEach((p, i) => say(`  ${i + 1}. recognised as our registered member: ${p.registrant_id ? (p.registrant_id === state.registrant ? 'YES' : 'a different registration') : 'no registration recorded'}; email recorded: ${p.user_email ? 'yes' : 'no'}; name recorded: ${p.name ? 'yes' : 'no'}; in the room ${p.join_time && p.leave_time ? `${mins(p.join_time, p.leave_time)} min` : p.duration != null ? `${Math.round(p.duration / 6) / 10} min` : 'time not given'}; joined ${p.join_time ? `${mins(state.at, p.join_time)} min after the room was created` : 'time not given'}; status ${p.status || 'not given'}`));
    }
  }
}
