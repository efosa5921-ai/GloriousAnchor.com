/**
 * Reminders by email, for everybody who has a prayer watch, half an hour before it. On for everybody until they turn
 * them off: on the members' page, or with the link at the foot of each email, which needs no sign-in.
 *
 *   POST /mail               { do: 'see' | 'set' | 'test', on, tz }: whether this member gets them
 *   GET, POST /stop-email    ?k=...: the link in the email. Opening it only asks, because mail programs open links by
 *                            themselves to check them; pressing the button (or the mail program's own "unsubscribe") stops them.
 *
 * Sent through Resend once the secret RESEND_API_KEY exists. Until then nothing is queued and the page says nothing of it.
 * altar/mail: { all: { uid: { email, tz, key, off } } }. The bridge may not read members' profiles by itself, so an
 * address is noted when its owner opens the page, or read as an administrator when one opens it.
 */
import { Problem, getDoc, load, change } from './store.js';

const ALL = { all: {} };
const MOST = 100; // Resend takes a hundred in one request
const ready = (env) => Boolean(env.RESEND_API_KEY);
const home = (env) => String(env.SITE_ORIGINS || '').split(',')[0].trim();
const zone = (tz) => { try { new Date().toLocaleString('en-US', { timeZone: tz }); return String(tz || '').slice(0, 60); } catch { return ''; } };
const newKey = () => crypto.randomUUID().replace(/-/g, '');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const goodAddress = (v) => /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(String(v || ''));

/** Everybody with a watch: those who chose one and those who lead one. */
const serving = (book) => new Set([...Object.entries(book?.people || {}).filter(([, p]) => p.slots?.length).map(([uid]) => uid), ...Object.values(book?.slots || {}).map((s) => s.leader).filter(Boolean)]);

/** One reminder, as Resend wants it. The same facts always give the same words, so that a second try is known for one. */
function letter(env, at, who) {
  const site = home(env); const stop = `${env.BRIDGE_URL}/stop-email?k=${who.key}`;
  const when = (timeZone) => new Date(at).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone }); const gmt = when('UTC');
  const time = who.tz ? when(who.tz) : `${gmt} GMT`; const day = (t) => t.split(' ')[0];
  const also = !who.tz || time === gmt ? '' : ` your time (${day(time) === day(gmt) ? gmt.replace(/^\w+ (at )?/, '') : gmt} GMT)`;
  const say = `Your prayer time begins in half an hour: ${time}${also}.`;
  return {
    from: env.MAIL_FROM, to: [who.email], reply_to: env.MAIL_REPLY, subject: `Your prayer time begins at ${time.replace(/^\w+ (at )?/, '')}`,
    text: `Shalom.\n\n${say}\n\nTo pray with us, open this page and press "Join the Prayer Room":\n${site}/members/\n\nIf you cannot come, press "Prayer altar" on the same page and tell us.\n\nGod bless you.\nGAIN Prayer Altar\n\n--\nYou get this because you have a prayer time with GAIN. To stop these emails: ${stop}`,
    html: `<div style="font:17px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1b2333;max-width:520px;margin:0 auto;padding:20px"><p>Shalom.</p><p><strong>${esc(say)}</strong></p><p style="margin:26px 0"><a href="${esc(site)}/members/" style="background:#14284b;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;display:inline-block;font-weight:600">Open the Prayer Room page</a></p><p>Press <strong>Join the Prayer Room</strong> there. If you cannot come, press <strong>Prayer altar</strong> on the same page and tell us.</p><p>God bless you.<br>GAIN Prayer Altar</p><p style="font-size:13px;color:#5b6475;border-top:1px solid #dde1e8;padding-top:14px;margin-top:28px">You get this because you have a prayer time with GAIN. <a href="${esc(stop)}" style="color:#5b6475">Stop these emails</a></p></div>`,
    headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
/** Resolves to 'sent', 'later' (worth another try) or 'refused'. */
async function post(env, letters, key) {
  try {
    const res = await fetch(`${env.MAIL_API || 'https://api.resend.com'}/emails/batch`, { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(letters) });
    const said = await res.json().catch(() => ({}));
    if (res.ok) return { state: 'sent' };
    return { state: res.status === 429 || res.status >= 500 || said.name === 'concurrent_idempotent_requests' ? 'later' : 'refused', why: `${res.status} ${String(said.name || '').replace(/\W/g, '').slice(0, 40)}` };
  } catch { return { state: 'later', why: 'no answer' }; }
}

/** Tell our own mailbox that a visitor has written. What they wrote and who they are stays in the members' area. */
export async function tellOffice(env, key, waiting = 0) {
  if (!ready(env) || !env.MAIL_REPLY) return;
  const say = waiting ? `${waiting} ${waiting === 1 ? 'message is' : 'messages are'} still waiting for an answer.` : 'A visitor has asked for prayer, given their life to Christ or sent a testimony.';
  const page = `${home(env)}/members/#requests`;
  await post(env, [{ from: env.MAIL_FROM, to: [env.MAIL_REPLY], subject: waiting ? 'Visitors are waiting for an answer' : 'Somebody has written to us on the website', text: `${say}\n\nRead it in the members' area, under Requests:\n${page}\n\nFor their privacy, this email does not say who it is or what they wrote.`, html: `<div style="font:17px/1.55 system-ui,sans-serif;color:#1b2333;max-width:520px;margin:0 auto;padding:20px"><p><strong>${esc(say)}</strong></p><p><a href="${esc(page)}" style="background:#14284b;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;display:inline-block;font-weight:600">Read it in the members' area</a></p><p style="font-size:14px;color:#5b6475">For their privacy, this email does not say who it is or what they wrote.</p></div>` }], key);
}

/** Put a watch's reminders in the queue: called while the timetable is being changed. */
export function queueMail(env, book, to, at) { if (ready(env) && to.length) (book.mail = book.mail || []).push({ to: [...new Set(to)], at }); }

/** Send what is waiting. Kept until Resend has taken it or the watch has begun; the key stops it from being sent twice. */
export async function sendMail(env, book, BOOK, now) {
  if (!book.mail?.length) return [];
  const all = (await load(env, 'mail')).data?.all || {}; const did = []; const done = [];
  for (const item of book.mail.slice(0, 2)) {
    const people = item.to.filter((uid) => all[uid]?.email && !all[uid].off).sort();
    if (new Date(item.at) <= now) { done.push(item.at); if (people.length) did.push(`emails given up: ${people.length}`); continue; }
    let keep = false;
    for (let i = 0; i < people.length; i += MOST) {
      const some = people.slice(i, i + MOST);
      const r = await post(env, some.map((uid) => letter(env, item.at, all[uid])), `watch/${item.at}/${i / MOST}`);
      did.push(r.state === 'sent' ? `emailed ${some.length}` : `emails ${r.state}: ${r.why}`);
      if (r.state === 'later') keep = true;
    }
    if (!keep) done.push(item.at);
  }
  if (done.length) await change(env, 'book', BOOK, (b) => { b.mail = (b.mail || []).filter((x) => !done.includes(x.at)); });
  return did;
}

/** POST /mail */
export async function mailFor(env, who, body) {
  const what = String(body?.do || 'see'); const { uid, profile } = who;
  if (!['see', 'set', 'test'].includes(what)) throw new Problem(400, 'unknown', 'That is not something this page can do.');
  if (!ready(env)) return { ready: false };
  const at = serving((await load(env, 'book')).data); const tz = zone(body.tz);
  let all = (await load(env, 'mail')).data?.all || {};
  const found = {};
  if (who.admin && what === 'see') { // people given a time who have not opened the page since
    for (const id of [...at].filter((x) => x !== uid && !all[x]).slice(0, 10)) { const m = await getDoc(env, `members/${id}`, who.token).catch(() => null); if (goodAddress(m?.email)) found[id] = { email: m.email, tz: '', key: newKey() }; }
  }
  const mine = all[uid]; const fits = goodAddress(profile.email);
  const stale = fits && at.has(uid) && (!mine || mine.email !== profile.email || (tz && mine.tz !== tz));
  if (stale || Object.keys(found).length || (what === 'set' && fits)) {
    ({ data: { all } } = await change(env, 'mail', ALL, (d) => {
      for (const [id, x] of Object.entries(found)) if (!d.all[id]) d.all[id] = x;
      if (stale || what === 'set') { const old = d.all[uid]; d.all[uid] = { email: profile.email, tz: tz || old?.tz || '', key: old?.key || newKey(), ...((what === 'set' ? body.on !== true : old?.off) ? { off: true } : {}) }; }
    }));
  }
  const on = fits && !all[uid]?.off;
  if (what === 'test') {
    if (!who.admin) throw new Problem(403, 'admins', 'Only administrators can do that.');
    if (!fits) throw new Problem(409, 'not-possible', 'Your profile has no email address we can use.');
    const r = await post(env, [letter(env, new Date(Math.ceil(Date.now() / 1800e3) * 1800e3).toISOString(), { email: profile.email, tz: tz || all[uid]?.tz || '', key: all[uid]?.key || 'none' })], `test/${newKey()}`);
    return { ready: true, on, email: profile.email, sent: r.state === 'sent', why: r.why };
  }
  return { ready: true, on, email: fits ? profile.email : undefined };
}

/** GET and POST /stop-email */
export async function stopMail(env, request) {
  const key = new URL(request.url).searchParams.get('k') || '';
  const page = (title, words, form = '') => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><body style="font:18px/1.55 system-ui,sans-serif;color:#1b2333;background:#f5f6f9;margin:0;padding:40px 20px"><main style="max-width:460px;margin:auto;background:#fff;padding:26px;border-radius:14px"><h1 style="font-size:1.35rem;margin-top:0">${title}</h1><p>${words}</p>${form}<p><a href="${esc(home(env))}/members/#altar" style="color:#14284b">Open the members' area</a></p></main></body></html>`, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' } });
  const old = () => page('This link is no longer in use', 'You can turn the emails on or off in the members\' area, under Prayer altar.');
  if (!/^[0-9a-f]{32}$/.test(key)) return old();
  if (request.method !== 'POST') return page('Stop the reminder emails?', 'We will no longer email you before your prayer time. You keep your prayer time, and any reminders on your phone.', '<form method="post"><button style="font:inherit;font-weight:600;background:#14284b;color:#fff;border:0;border-radius:10px;padding:14px 22px;cursor:pointer">Stop the emails</button></form>');
  let hit = false;
  await change(env, 'mail', ALL, (d) => { const x = Object.values(d.all).find((v) => v.key === key); hit = Boolean(x); if (!x || x.off) return false; x.off = true; });
  return hit ? page('The emails are stopped', 'You still have your prayer time. You can turn the emails on again in the members\' area, under Prayer altar.') : old();
}

export const forgetMail = (env, uid) => change(env, 'mail', ALL, (d) => { if (!d.all[uid]) return false; delete d.all[uid]; });
