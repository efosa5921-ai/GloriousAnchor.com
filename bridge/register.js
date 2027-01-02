/**
 * The register: for the people an administrator has marked, whether each of their watches was kept.
 *
 *   POST /register   administrators only: a month of the register, who is on it, the rules, and corrections
 *   every 2 minutes  note who is expected when a watch begins; when it has ended, note who came (called by altar.js)
 *
 * Everybody else simply prays: nothing is written about them here. Who was expected is noted at the moment a watch
 * begins, so changing one's watch afterwards does not change the past. What is kept is the bare facts (minutes), and
 * "late" or "absent" is worked out from them when somebody looks, so the rules can change without losing anything.
 * Somebody who takes some hours of a watch is looked at for those hours only: `part`, in hours from its start.
 *
 * One document a day, altar/register-2027-01-31, and one with the names, altar/register-names. When a member deletes
 * their account the name goes, and what is left can no longer be tied to anybody.
 */
import { Problem, getDoc, find, load, loadMany, change, deleteDoc } from './store.js';
import { hoursOf } from './hours.js';

const HOUR = 3600e3;
const WAIT = 12 * 60e3; // after a watch: by then a lost "left" message has been put right by the upkeep
export const RULES = { late: 5, stay: 50, notice: 24 }; // minutes allowed; per cent of the watch; hours beforehand
const STATES = ['present', 'late', 'absent', 'excused'];
const dayOf = (iso) => `register-${iso.slice(0, 10)}`;
const slotAt = (d) => `${d.getUTCDay()}-${String(d.getUTCHours()).padStart(2, '0')}`;
/** When the watch going on now began. */
export const begun = ({ length, first }, now) => new Date(Math.floor((+now - first * HOUR) / (length * HOUR)) * length * HOUR + first * HOUR);

/** Present, late, absent or excused, from the facts of one watch. Someone who came is never "excused". */
export function judge(p, len, rules) {
  if (p.fix) return p.fix.as;
  if (p.mins >= (len * 60 * rules.stay) / 100) return p.in > rules.late ? 'late' : 'present';
  return p.told !== undefined && p.told >= rules.notice * 60 ? 'excused' : 'absent';
}

/** What the Prayer Room's records say of one person during one watch: overlapping stays are counted once. */
// Unsure: the "left" message was lost, or somebody who came in long before the watch has still not been seen to leave.
export function presence(visits, start, end, now) {
  const stays = visits.filter((v) => v.joinAt).map((v) => [Math.max(+start, +new Date(v.joinAt)), Math.min(+end, v.leaveAt ? +new Date(v.leaveAt) : +now), v.lost || (!v.leaveAt && start - new Date(v.joinAt) > HOUR)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  if (!stays.length) return { mins: 0 };
  let ms = 0; let until = 0;
  for (const [a, b] of stays) { ms += Math.max(0, b - Math.max(a, until)); until = Math.max(until, b); }
  return { mins: Math.round(ms / 60e3), in: Math.floor((stays[0][0] - start) / 60e3), out: Math.round((until - start) / 60e3), ...(stays.some((s) => s[2]) ? { unsure: true } : {}) };
}

/** Who on the register is expected at the watch that began at `start`. */
export function expected(book, start) {
  const id = slotAt(start); const key = start.toISOString(); const who = {};
  for (const [uid, since] of Object.entries(book.marked)) {
    const lead = book.slots[id]?.leader === uid; const p = book.people[uid];
    if (!(lead || p?.slots.includes(id))) continue;
    const part = lead ? undefined : p?.part?.[id]; const mine = new Date(+start + hoursOf(lead ? null : p, id, book.length)[0] * HOUR);
    if (since > mine.toISOString()) continue;
    const told = p?.away[id] === key ? Math.floor((mine - new Date(p.noted?.[id] || mine)) / 60e3) : -1;
    who[uid] = { name: p?.name || book.slots[id]?.leaderName || '', country: p?.country || '', ...(lead ? { lead } : {}), ...(part ? { part } : {}), ...(told >= 0 ? { told } : {}) };
  }
  return who;
}

/**
 * Something about this person changed while a watch is going on. If their own hours in it have not begun, they are expected
 * as it stands now: at the new hours, for the first time, or after telling us that they cannot come.
 */
export function recheck(book, uid, now) {
  const start = begun(book, now); const key = start.toISOString(); if (!uid || (book.frozen !== key && now - start <= HOUR / 2)) return; // not noted yet: it will be, as it stands
  const e = expected(book, start)[uid]; if (!e || +start + (e.part?.[0] || 0) * HOUR <= +now) return;
  const item = book.closing.find((c) => c.at === key); const old = item?.who[uid];
  if (old && +start + (old.part?.[1] || book.length) * HOUR <= +now) return; // they have had their prayer time
  book.frozen = key;
  if (item) item.who[uid] = e; else book.closing.push({ at: key, len: book.length, who: { [uid]: e } });
}

/** Every two minutes, before anything is sent: it cannot wait until a long notice has gone out. `BOOK` is the empty timetable. */
export async function noteExpected(env, book, BOOK, now) {
  const did = [];
  const start = begun(book, now); const key = start.toISOString();
  if (book.frozen !== key && Object.keys(book.marked).length) {
    ({ data: book } = await change(env, 'book', BOOK, (b) => {
      if (b.frozen === key || b.length !== book.length || b.first !== book.first) return false;
      b.frozen = key;
      const who = now - start <= HOUR / 2 ? expected(b, start) : {}; // if we were away for longer than that, better nothing than something unfair
      if (Object.keys(who).length) { b.closing.push({ at: key, len: b.length, who }); did.push(`register: ${Object.keys(who).length} expected`); }
    }));
  }
  return { book, did };
}

/** Every two minutes when nothing is being sent: write up one watch that has ended. */
export async function keepRegister(env, book, BOOK, now) {
  const did = [];
  const item = book.closing.find((c) => +new Date(c.at) + c.len * HOUR + WAIT <= +now);
  if (!item) return did;
  const from = new Date(item.at); const end = new Date(+from + item.len * HOUR);
  // A visit is filed under the day it began: the day before, the day of the watch and, when it runs past midnight, the day after.
  const visits = (await Promise.all([...new Set([+from - 24 * HOUR, +from, +end - 1].map((d) => new Date(d).toISOString().slice(0, 10)))].map((day) => find(env, 'attendance', { day })))).flat();
  const people = {};
  for (const [uid, { name, country, ...p }] of Object.entries(item.who)) {
    const [a, b] = p.part || [0, item.len]; people[uid] = { ...p, ...presence(visits.filter((v) => v.uid === uid), new Date(+from + a * HOUR), new Date(+from + b * HOUR), now) };
  }
  await change(env, dayOf(item.at), { turns: {} }, (d) => { if (d.turns[item.at]) return false; d.turns[item.at] = { len: item.len, people, ...(item.skip ? { skip: true } : {}) }; });
  await change(env, 'register-names', { all: {} }, (n) => {
    let any = false;
    for (const [uid, { name, country }] of Object.entries(item.who)) if (name && (n.all[uid]?.name !== name || (country && n.all[uid]?.country !== country))) { n.all[uid] = { name, country: country || n.all[uid]?.country || '' }; any = true; }
    return any;
  });
  await change(env, 'book', BOOK, (b) => { const n = b.closing.length; b.closing = b.closing.filter((c) => c.at !== item.at); return b.closing.length !== n; });
  did.push('register: a watch is written up');
  return did;
}

/** Once a day: the register is kept for about thirteen months. */
export const clearRegister = (env, now) => deleteDoc(env, `altar/${dayOf(new Date(now - 400 * 24 * HOUR).toISOString())}`);

export const whole = (v, min, max) => { const n = Math.round(Number(v)); if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw new Problem(409, 'not-possible', `Please give a number from ${min} to ${max}.`); return n; };

/** Everybody recorded in one month, with each of their watches judged by the rules: [{ uid, name, country, turns }]. */
export async function readMonth(env, month, rules) {
  const days = Array.from({ length: 31 }, (_, i) => `register-${month}-${String(i + 1).padStart(2, '0')}`);
  const docs = await loadMany(env, [...days, 'register-names']);
  const names = docs['register-names']?.all || {}; const people = {};
  for (const d of days) for (const [at, t] of Object.entries(docs[d]?.turns || {})) for (const [uid, p] of Object.entries(t.people)) {
    const x = people[uid] || (people[uid] = { uid, name: names[uid]?.name || 'Former member', country: names[uid]?.country || '', turns: [] });
    const { fix, part, ...facts } = p; const len = part ? part[1] - part[0] : t.len;
    x.turns.push({ at, len, ...(part?.[0] ? { from: part[0] } : {}), ...(part ? { of: t.len } : {}), ...facts, state: t.skip ? 'skip' : judge(p, len, rules), ...(fix ? { fixed: true } : {}) });
  }
  for (const x of Object.values(people)) x.turns.sort((a, b) => a.at.localeCompare(b.at));
  return Object.values(people).sort((a, b) => a.name.localeCompare(b.name));
}

/** POST /register, for somebody already known to be an administrator. */
export async function registerFor(env, who, body, BOOK, now) {
  const what = String(body.do || 'see');
  const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(body.month) ? body.month : now.toISOString().slice(0, 7);
  if (what === 'mark') {
    if (!/^[A-Za-z0-9]{6,128}$/.test(body.uid)) throw new Problem(409, 'not-possible', 'Please choose somebody from the list.');
    if (body.on === true && !(await getDoc(env, `members/${body.uid}`, who.token))) throw new Problem(409, 'not-possible', 'That member has deleted their profile.');
    await change(env, 'book', BOOK, (b) => {
      if (body.on === true) { if (b.marked[body.uid]) return false; b.marked[body.uid] = now.toISOString(); if (b.people[body.uid]) b.people[body.uid].wants = []; recheck(b, body.uid, now); } else { if (!b.marked[body.uid]) return false; delete b.marked[body.uid]; }
      return true;
    });
  } else if (what === 'rules') {
    const rules = { late: whole(body.late, 0, 60), stay: whole(body.stay, 1, 100), notice: whole(body.notice, 0, 168) };
    await change(env, 'book', BOOK, (b) => { b.rules = rules; });
  } else if (what === 'fix') {
    const at = String(body.at || ''); const as = String(body.as || '');
    if (!/^20\d\d-\d\d-\d\dT\d\d:00:00\.000Z$/.test(at) || !(as === '' || as === 'skip' || STATES.includes(as))) throw new Problem(409, 'not-possible', 'Please choose what to record.');
    await change(env, dayOf(at), { turns: {} }, (d) => {
      const t = d.turns[at]; const p = t && Object.hasOwn(t.people, String(body.uid)) ? t.people[body.uid] : null;
      if (!p) throw new Problem(409, 'not-possible', 'That entry is no longer there.');
      if (as === 'skip') { t.skip = true; return true; } // nobody is counted for this watch: the room was down, say
      delete t.skip; delete p.fix;
      if (as) p.fix = { as, by: who.uid, at: now.toISOString() };
      return true;
    });
  } else if (what !== 'see') throw new Problem(400, 'unknown', 'That is not something this page can do.');

  const book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
  const people = await readMonth(env, month, book.rules);
  return { month, rules: book.rules, marked: Object.keys(book.marked), people };
}

/** Somebody is deleting their account: their name goes, and with it any tie to a person. */
export const forgetRegister = (env, uid) => change(env, 'register-names', { all: {} }, (n) => (n.all[uid] ? delete n.all[uid] : false));
