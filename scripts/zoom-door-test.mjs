#!/usr/bin/env node
/**
 * Does the Prayer Room's door behave as the bridge assumes? Run by hand from the "Zoom door test" workflow.
 * It makes a short-lived copy of the room on the real Zoom account, registers the address in ZOOM_TEST_EMAIL, and
 * enters it with a real browser (Zoom's own "join from your browser" page), to see:
 *   1. is someone already in the room put out when their link is switched off?
 *   2. is a switched-off link refused?
 *   3. can someone with no registration get in?
 *   4. does the link work again once it is switched back on?
 * The copy is deleted at the end. This repository and its logs are public: nothing printed names a person, a
 * meeting, a passcode or a link. If Zoom asks the browser to prove it is human, the test stops there.
 */
import { chromium } from 'playwright';

const env = (k) => String(process.env[k] || '').trim();
const ACCOUNT = env('ZOOM_ACCOUNT_ID'); const ID = env('ZOOM_CLIENT_ID'); const SECRET = env('ZOOM_CLIENT_SECRET'); const EMAIL = env('ZOOM_TEST_EMAIL');
const API = 'https://api.zoom.us/v2';
const say = (line) => console.log(line);
const safe = (s) => String(s ?? '').replace(/[\w.+-]+@[\w.-]+/g, '[email]').replace(/https?:\/\/\S+/g, '[link]').replace(/\b[\d\s-]{5,}\b/g, ' [number] ').replace(/\b[\w-]{20,}\b/g, '[id]').replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

// ---- the browser ---------------------------------------------------------------------------------------------------
// An ordinary browser window (on a virtual screen), not disguised in any way. If Zoom's robot check turns it away
// or asks for proof of a human, the test stops: that check is Zoom's to make and is not worked around.
const browser = await chromium.launch({ headless: false, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const person = async () => { const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'camera'], locale: 'en-US' }); return { ctx, page: await ctx.newPage() }; };

/** What the page shows, across its frames: whether we are in the meeting, and its words and buttons (made safe to print). */
async function look(page) {
  const out = { in: false, human: false, text: '', buttons: [] };
  for (const f of page.frames()) {
    if (/recaptcha|hcaptcha|turnstile/i.test(f.url())) continue; // the check's own frames: judged from the page that holds them
    const got = await f.evaluate(() => {
      const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const buttons = [...document.querySelectorAll('button, [role=button], a.btn, input[type=submit]')].filter(seen).map((b) => (b.getAttribute('aria-label') || b.innerText || b.value || '').trim().replace(/\s+/g, ' ')).filter(Boolean);
      return {
        in: buttons.some((b) => /^leave$/i.test(b)) || Boolean(document.querySelector('.footer__leave-btn-container, #wc-footer, .meeting-app footer, [class*="footer-button"]')),
        // A challenge is a visible puzzle or tick-box. The small "protected by reCAPTCHA" badge on every Zoom page is not one.
        human: [...document.querySelectorAll('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"]')].some((x) => { const r = x.getBoundingClientRect(); const st = getComputedStyle(x.parentElement?.parentElement || x); return !x.closest('.grecaptcha-badge') && r.width > 100 && r.height > 60 && st.visibility !== 'hidden' && st.display !== 'none' && r.top > -1000; }),
        text: (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 700), buttons: buttons.slice(0, 30),
      };
    }).catch(() => null);
    if (!got) continue;
    out.in ||= got.in; out.human ||= got.human; out.text += ` ${got.text}`; out.buttons.push(...got.buttons);
  }
  out.human ||= /verify (that )?you are (a )?human|are you a robot|i'm not a robot|select all (images|squares)/i.test(out.text);
  return out;
}
const show = (label, s) => say(`    ${label}: ${s.in ? 'IN THE MEETING' : 'not in the meeting'}; page says "${safe(s.text).slice(0, 420)}"; buttons [${[...new Set(s.buttons)].map((b) => safe(b).slice(0, 40)).slice(0, 18).join(' | ')}]`);

/** Try to enter with a link, the way a person would: accept the notices, give a name, press Join. */
async function enter(page, url, name, seconds = 75) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => say(`    (the page was slow to load: ${safe(e.message).slice(0, 80)})`));
  const until = Date.now() + seconds * 1000; let s = await look(page);
  while (Date.now() < until) {
    s = await look(page);
    if (s.in) return s;
    if (s.human) { say('    Zoom is asking the browser to prove it is human: stopping here.'); return s; }
    for (const f of page.frames()) {
      await f.evaluate((who) => {
        const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const box = [...document.querySelectorAll('#input-for-name, input[placeholder*="name" i], input[aria-label*="name" i]')].find(seen);
        if (box && !box.value) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(box, who); box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })); }
        const press = (re) => { const b = [...document.querySelectorAll('button, [role=button], a.btn, input[type=submit]')].filter(seen).find((x) => re.test((x.getAttribute('aria-label') || x.innerText || x.value || '').trim()) && !x.disabled); if (b) b.click(); return Boolean(b); };
        press(/^(accept( all)?( cookies)?|i agree|agree|got it|ok|okay|continue without (audio|microphone|camera).*|continue)$/i) || press(/^join( meeting)?$/i) || press(/^join from (your )?browser$/i);
      }, name).catch(() => {});
    }
    await sleep(3000);
  }
  return look(page);
}

// ---- the copy of the room ------------------------------------------------------------------------------------------
const start = new Date(Date.now() + 864e5); start.setUTCHours(3, 0, 0, 0);
const made = await call('POST', '/users/me/meetings', {
  topic: 'GAIN door test (delete me)', type: 8, start_time: `${start.toISOString().slice(0, 19)}Z`, duration: 60, timezone: 'UTC', recurrence: { type: 1, repeat_interval: 1, end_times: 3 },
  settings: { approval_type: 1, registration_type: 1, registrants_confirmation_email: false, registrants_email_notification: false, email_notification: false, join_before_host: true, jbh_time: 0, waiting_room: false, meeting_authentication: false, mute_upon_entry: true, host_video: false, participant_video: false, auto_recording: 'none', audio: 'both' },
});
if (!made.ok) { say(`✗ Could not create the test meeting (${why(made)}).`); await browser.close(); process.exit(1); }
const id = made.data.id;
const status = (action, rid) => call('PUT', `/meetings/${id}/registrants/status`, { action, registrants: [{ id: rid }] });
const running = async () => (await call('GET', `/meetings/${id}`)).data.status;
const t0 = Date.now(); const at = () => `+${Math.round((Date.now() - t0) / 1000)}s`;
try {
  const reg = await call('POST', `/meetings/${id}/registrants`, { email: EMAIL, first_name: 'Door', last_name: 'Test' });
  if (!reg.ok) throw new Error(`could not register the test address (${why(reg)})`);
  const rid = reg.data.registrant_id;
  const on = await status('approve', rid);
  const list = await call('GET', `/meetings/${id}/registrants?status=approved&page_size=100`);
  const link = (list.data.registrants || []).find((x) => x.id === rid)?.join_url;
  if (!on.ok || !link) throw new Error(`could not switch the link on (${why(on)})`);
  const u = new URL(link); const web = (withToken) => `${u.origin}/wc/join/${id}?${withToken ? `tk=${encodeURIComponent(u.searchParams.get('tk') || '')}&` : ''}pwd=${encodeURIComponent(u.searchParams.get('pwd') || made.data.encrypted_password || '')}`;
  say(`✓ A copy of the room is made; the test address is registered and its link is switched on. The link ${u.searchParams.get('tk') ? 'carries a personal token' : 'carries NO personal token'}.`);

  say('1. Entering with the link while it is on:');
  const a = await person();
  let s = await enter(a.page, web(true), 'Door Test');
  show(at(), s); say(`    Zoom says the meeting is "${await running()}".`);
  if (!s.in) throw new Error('the browser could not get into the meeting, so the rest cannot be judged');

  say('2. Switching the link off while they are in the room, and watching for two and a half minutes:');
  const off = await status('deny', rid);
  say(`    ${at()}: switched off (${off.ok ? 'accepted' : why(off)}).`);
  let stayed = true;
  for (let i = 0; i < 10; i++) { await sleep(15000); s = await look(a.page); if (!s.in) { stayed = false; show(at(), s); break; } }
  say(stayed ? `    ${at()}: STILL IN THE ROOM. Switching a link off does not put its owner out.` : '    PUT OUT of the room after the link was switched off.');

  say('3. Someone else opening the same link while it is off:');
  const b = await person();
  const s2 = await enter(b.page, web(true), 'Someone Else', 60);
  show(at(), s2); say(s2.in ? '    THE SWITCHED-OFF LINK STILL LET SOMEONE IN.' : '    The switched-off link did not let them in.');
  await b.ctx.close();

  say('4. Someone with no registration at all, using only the meeting\'s number and passcode:');
  const c = await person();
  const s3 = await enter(c.page, web(false), 'A Guest', 60);
  show(at(), s3); say(s3.in ? '    A PERSON WITH NO REGISTRATION GOT IN.' : '    A person with no registration did not get in.');
  await c.ctx.close();

  if (stayed) {
    say('5. The person in the room loses their connection for 30 seconds while their link is off:');
    await a.ctx.setOffline(true); await sleep(30000); await a.ctx.setOffline(false); await sleep(60000);
    s = await look(a.page); show(at(), s);
    say(s.in ? '    Back in the room after the connection returned (in this browser; the phone app may differ).' : '    NOT back in the room after the connection returned (in this browser; the phone app may differ).');
  }
  await a.ctx.close();
  say(`    ${at()}: everyone has left.`);

  say('6. Switching the link back on and entering again:');
  for (let i = 0; i < 12 && (await running()) === 'started'; i++) await sleep(10000);
  const again = await status('approve', rid);
  const d = await person();
  const s4 = await enter(d.page, web(true), 'Door Test');
  show(at(), s4); say(s4.in ? `    The link works again once switched on (${again.ok ? 'accepted' : why(again)}).` : `    THE LINK DID NOT WORK after being switched back on (${again.ok ? 'accepted' : why(again)}).`);
  await sleep(20000); await d.ctx.close();

  say('7. Zoom\'s own record of who was in the room:');
  for (let i = 0; i < 15 && (await running()) === 'started'; i++) await sleep(10000);
  const inst = await call('GET', `/past_meetings/${id}/instances`);
  for (const m of (inst.data.meetings || []).sort((x, y) => String(x.start_time).localeCompare(String(y.start_time)))) {
    let past = null;
    for (let i = 0; i < 6; i++) { past = await call('GET', `/past_meetings/${encodeURIComponent(encodeURIComponent(m.uuid))}/participants?page_size=100`); if (past.ok) break; await sleep(10000); }
    say(`    Sitting that began ${Math.round((new Date(m.start_time) - t0) / 1000)}s after the start of this test:${past.ok ? '' : ` Zoom's list is not ready (${why(past)})`}`);
    for (const q of past.data.participants || []) say(`      ${q.registrant_id === rid ? 'the registered person' : q.registrant_id ? 'another registration' : 'NO registration'}; in at ${Math.round((new Date(q.join_time) - t0) / 1000)}s, out at ${Math.round((new Date(q.leave_time) - t0) / 1000)}s; status ${safe(q.status)}`);
  }
} catch (e) {
  say(`✗ ${safe(e.message)}`);
} finally {
  await browser.close().catch(() => {});
  const gone = await call('DELETE', `/meetings/${id}?schedule_for_reminder=false`);
  say(gone.ok ? '✓ The test meeting is deleted.' : `✗ The test meeting could NOT be deleted (${why(gone)}): delete "GAIN door test (delete me)" by hand in Zoom.`);
}
