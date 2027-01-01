/**
 * What visitors send us without signing in, and what administrators do with it.
 *
 *   POST /care           { kind: 'prayer' | 'decision' | 'testimony', name, country, contact, text, anon, agree }
 *   GET  /testimonies    the testimonies an administrator has approved, for everybody
 *   POST /care-desk      { do: 'see' | 'done' | 'approve' | 'hide' | 'remove', id }: administrators only, signed in
 *
 * altar/care: { list: [{ id, kind, name, country, contact, text, anon, at, state, doneAt }], day, by, n, told }. Nothing a
 * visitor sends is public until an administrator approves it, and only a testimony can be. What is sent by way of
 * contact never leaves the desk. Prayers and decisions are deleted after KEEP days, and sooner once they are dealt with.
 */
import { Problem, load, change, cached, held } from './store.js';
import { tellOffice } from './mail.js';

const BLANK = { list: [], day: '', by: {}, n: 0, told: '' };
const DAY = 24 * 3600e3;
export const KEEP = { waiting: 60, done: 30 }; // days
const MOST = { all: 400, day: 200, one: 15 }; // kept at once; taken in a day; from one connection in a day (a whole town can share one on a phone network)
const KINDS = ['prayer', 'decision', 'testimony'];
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/ +/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const bad = (message, code = 'not-possible') => new Problem(409, code, message);

/** A connection, as a mark that means nothing by tomorrow: its address is never kept. */
async function markOf(env, request, day) {
  const from = request.headers.get('CF-Connecting-IP') || 'unknown';
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${day}|${env.BRIDGE_PASSWORD}|${from}`));
  return [...new Uint8Array(sum)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** POST /care */
export async function care(env, request, body, now = new Date()) {
  const ours = String(env.SITE_ORIGINS || '').split(',').map((s) => s.trim());
  if (!ours.includes(request.headers.get('Origin') || '')) throw new Problem(403, 'elsewhere', 'Please use the form on our own site.');
  if (clean(body.website, 200)) return { ok: true }; // a box people cannot see: only a robot fills it in, and it is told nothing
  if (!KINDS.includes(body.kind)) throw new Problem(400, 'unknown', 'That is not something this page can do.');
  const text = clean(body.text, body.kind === 'testimony' ? 3000 : 1000); const name = clean(body.name, 60);
  if (!name) throw bad('Please tell us your first name.', 'name');
  if (body.kind !== 'decision' && text.length < 5) throw bad('Please write something first.', 'text');
  if (body.agree !== true) throw bad('Please tick the box first.', 'agree');
  const day = now.toISOString().slice(0, 10); const mark = await markOf(env, request, day);
  let tell = false;
  await change(env, 'care', BLANK, (c) => {
    tell = false;
    if (c.day !== day) { c.day = day; c.by = {}; c.n = 0; }
    if (c.n >= MOST.day || (c.by[mark] || 0) >= MOST.one || c.list.length >= MOST.all) throw new Problem(429, 'full', `We cannot take any more messages here today. Please write to ${env.MAIL_REPLY || 'us by email'}.`);
    c.n += 1; c.by[mark] = (c.by[mark] || 0) + 1;
    c.list.unshift({ id: crypto.randomUUID().replace(/-/g, '').slice(0, 16), kind: body.kind, name, country: clean(body.country, 60), contact: clean(body.contact, 120), text, ...(body.anon === true ? { anon: true } : {}), at: now.toISOString(), state: 'waiting' });
    if (!c.told || now - new Date(c.told) > 10 * 60e3) { c.told = now.toISOString(); tell = true; }
  });
  if (tell) await tellOffice(env, `care/${now.toISOString()}`).catch(() => {}); // it is safely kept, whatever becomes of the email
  return { ok: true };
}

/** GET /testimonies */
export async function testimonies(env) {
  return cached('testimonies', async () => {
    const list = ((await load(env, 'care')).data || BLANK).list.filter((x) => x.kind === 'testimony' && x.state === 'shown');
    return { token: { list: list.slice(0, 100).map((x) => ({ id: x.id, text: x.text, at: x.shownAt || x.at, ...(x.anon ? {} : { name: x.name }), country: x.country || undefined })) }, until: Date.now() + 60e3 };
  });
}

/** POST /care-desk */
export async function careDesk(env, who, body, now = new Date()) {
  if (!who.admin) throw new Problem(403, 'admins', 'Only administrators can do that.');
  const what = String(body?.do || 'see'); let data;
  if (what === 'see') data = (await load(env, 'care')).data || BLANK;
  else {
    ({ data } = await change(env, 'care', BLANK, (c) => {
      const x = c.list.find((y) => y.id === body.id);
      if (!x) throw bad('That message is no longer here.');
      if (what === 'remove') c.list = c.list.filter((y) => y !== x);
      else if (what === 'done' && x.kind !== 'testimony') { x.state = 'done'; x.doneAt = now.toISOString(); }
      else if (what === 'approve' && x.kind === 'testimony') { x.state = 'shown'; x.shownAt = x.shownAt || now.toISOString(); }
      else if (what === 'hide' && x.kind === 'testimony') x.state = 'waiting';
      else throw new Problem(400, 'unknown', 'That is not something this page can do.');
    }));
    held.delete('testimonies');
  }
  return { list: data.list };
}

/** Once a day: delete what has been kept long enough, and say so if anybody is still waiting for an answer. */
export async function tidyCare(env, now) {
  const before = (await load(env, 'care')).data; if (!before) return [];
  const old = (x) => x.state !== 'shown' && (now - new Date(x.at) > KEEP.waiting * DAY || (x.doneAt && now - new Date(x.doneAt) > KEEP.done * DAY));
  if (before.list.some(old)) await change(env, 'care', BLANK, (c) => { c.list = c.list.filter((x) => !old(x)); });
  const waiting = before.list.filter((x) => x.state === 'waiting' && !old(x) && now - new Date(x.at) > DAY / 2).length;
  if (waiting) await tellOffice(env, `care-waiting/${now.toISOString().slice(0, 10)}`, waiting).catch(() => {});
  return waiting ? [`${waiting} visitor message(s) waiting`] : [];
}
