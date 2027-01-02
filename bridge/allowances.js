/**
 * Allowances: what the register comes to, for the people an administrator has given units. Twice a month: one payment
 * for the 1st to the 15th and one for the 16th to the end.
 *
 *   POST /allowances   administrators only: one payment worked out, the settings, each person's units, and approval
 *
 * Nothing is paid from here, and no amount is written in this code: the value of a unit, the exchange rate and
 * everybody's units are kept in altar/allowances, which only the bridge can read. An approved payment is kept as it
 * stood, in altar/allowances-2027-01-1 (or -2), so that a later correction or a new rate does not change it.
 *
 * A person has units that follow attendance, shared equally over the prayer times of a full month, and units that are
 * always given. A full month is every weekday, every Saturday and Sunday, or every day of that month (in GMT, like the
 * watches), so somebody who begins half way through is given half.
 *
 * Every prayer time of a month is worth the same, in either payment. The second payment is that of its own days and
 * whatever puts the first one right: a correction made after it was approved, or a watch left out for everybody. What is
 * always given is halved between them, and begins with the payment in whose days somebody began to serve (`since`).
 *
 * A prayer time is worth what was agreed when it was kept. When an administrator confirms somebody on other days, hours
 * or in another role, the terms until then are kept in `was`. Units typed on the page by hand are a correction instead,
 * and count for everything not yet approved. `hours` is how much of a watch the units were given for, when not all of it.
 *
 * altar/allowances: { unit, currency, rate, late, excused, people: { uid: { name, pray, fixed, group, hours, since, was: [{ until, pray, group, hours }] } } }
 */
import { Problem, getDoc, load, loadMany, change } from './store.js';
import { readMonth, whole } from './register.js';
import { hoursOf } from './hours.js';

const GROUPS = { weekdays: [1, 2, 3, 4, 5], weekend: [6, 0], daily: [0, 1, 2, 3, 4, 5, 6] };
export const BLANK = { unit: 0, currency: 'USD', rate: 1, late: 100, excused: 0, people: {} }; // late and excused: per cent of a prayer time
const no = (message) => new Problem(409, 'not-possible', message);
const number = (v, min, max) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw no(`Please give a number from ${min} to ${max}.`); return Math.round(n * 100) / 100; };

/** Which payment a day of the month belongs to, from "2027-01-15..." (in GMT, by when the watch began). */
export const halfOf = (iso) => (Number(iso.slice(8, 10)) <= 15 ? 1 : 2);

/** How many prayer times a full month has for a group, or one half of it. */
export function full(month, group, half = 0) {
  const [y, m] = month.split('-').map(Number); let n = 0;
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) if (GROUPS[group].includes(d.getUTCDay()) && (!half || halfOf(d.toISOString()) === half)) n++;
  return n;
}

/** How many hours of each watch somebody keeps, when it is not all of them (the average, if it is not the same every day). */
export function hoursKept(book, uid) {
  const p = book.people[uid]; if (!p?.slots.length) return null;
  const n = p.slots.reduce((sum, id) => { const [a, b] = hoursOf(p, id, book.length); return sum + b - a; }, 0) / p.slots.length;
  return n === book.length ? null : n;
}
/** What was agreed with somebody until now, to be kept beside `next`, which begins now. */
export function history(old, next, hours, now) {
  const was = old?.was || []; if (!old) return was;
  const before = { pray: old.pray, group: old.group, hours: old.hours === undefined ? hours : old.hours };
  return ['pray', 'group', 'hours'].every((k) => before[k] === next[k]) ? was : [...was, { until: now.toISOString(), ...before }].slice(-8);
}
const termsAt = (p, at) => p.was?.find((w) => at < w.until) || p;
/** Had they begun to serve by the end of these days? */
const begunBy = (p, month, half) => !p.since || p.since.slice(0, 10) <= `${month}-${half === 1 ? 15 : 31}`;

/** The units some prayer times come to. `all` are those of the whole month, which say how many a full month has. */
function value(p, some, all, month, set) {
  const worth = { present: 1, late: set.late / 100, excused: set.excused / 100, absent: 0, skip: 0 };
  const tops = {}; // never more prayer times than a full month has; one left out for everyone (the room was down) is taken out of it
  const top = (g) => { if (tops[g] === undefined) { const mine = all.filter((t) => termsAt(p, t.at).group === g); tops[g] = Math.max(full(month, g) - mine.filter((t) => t.state === 'skip').length, mine.reduce((n, t) => n + worth[t.state], 0)); } return tops[g]; };
  return some.reduce((sum, t) => {
    const w = termsAt(p, t.at); if (!worth[t.state] || !top(w.group)) return sum;
    return sum + (w.pray * worth[t.state] * (w.hours || t.of ? t.len / (w.hours || t.of) : 1)) / top(w.group);
  }, 0);
}

/**
 * One person's payment. `first` is their line in the approved first payment: null when it has none for them, and not
 * given at all while that payment is not approved.
 */
export function work(p, turns, month, half, set, first) {
  const n = { present: 0, late: 0, absent: 0, excused: 0, skip: 0 }; const these = turns.filter((t) => halfOf(t.at) === half); for (const t of these) n[t.state]++;
  const own = value(p, these, turns, month, set); const early = turns.filter((t) => halfOf(t.at) === 1);
  const settle = half === 1 || first === undefined ? 0 : first ? value(first, early, turns, month, set) - first.prayed : value(p, early, turns, month, set);
  const prayed = Math.max(0, own + settle);
  const always = !begunBy(p, month, half) ? 0 : half === 2 && first === null && begunBy(p, month, 1) ? p.fixed : p.fixed / 2; // somebody forgotten in the first is given both halves
  const units = always + prayed; const amount = Math.round(units * set.unit); const two = (x) => Math.round(x * 100) / 100;
  return { ...n, times: Math.max(0, full(month, p.group, half) - n.skip), units: two(units), amount, dollars: two(amount / set.rate), prayed, settled: two(prayed - own) };
}

export async function allowancesFor(env, who, body, BOOK, now) {
  const what = String(body.do || 'see'); const current = now.toISOString().slice(0, 7);
  const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(body.month) ? body.month : current;
  const half = [1, 2].includes(body.half) ? body.half : month === current ? halfOf(now.toISOString()) : 2;
  if (what === 'settings') {
    if (!/^[A-Z]{3}$/.test(body.currency)) throw no('Please give the currency as three capital letters, such as USD.');
    const next = { unit: number(body.unit, 0, 1e9), currency: body.currency, rate: number(body.rate, 0.01, 1e7), late: whole(body.late, 0, 100), excused: whole(body.excused, 0, 100) };
    await change(env, 'allowances', BLANK, (a) => { Object.assign(a, next); });
  } else if (what === 'person') {
    if (!/^[A-Za-z0-9]{6,128}$/.test(body.uid)) throw no('Please choose somebody from the list.');
    if (body.on === false) await change(env, 'allowances', BLANK, (a) => (a.people[body.uid] ? delete a.people[body.uid] : false));
    else {
      if (!Object.hasOwn(GROUPS, String(body.group))) throw no('Please choose what a full month is.');
      const next = { pray: number(body.pray, 0, 1000), fixed: number(body.fixed, 0, 1000), group: body.group };
      if (!next.pray && !next.fixed) throw no('Please give this person some units.');
      const profile = await getDoc(env, `members/${body.uid}`, who.token);
      if (!profile) throw no('That member has deleted their profile.');
      const table = { ...BOOK, ...((await load(env, 'book')).data || {}) }; const at = now.toISOString(); const hours = hoursKept(table, body.uid);
      await change(env, 'allowances', BLANK, (a) => {
        const old = a.people[body.uid]; const began = table.marked[body.uid] < at ? table.marked[body.uid] : at; // already serving: from then
        // The same units saved again are still for the hours they were given for.
        a.people[body.uid] = { ...next, hours: old?.pray === next.pray && old.hours !== undefined ? old.hours : hours, since: old?.since || began, was: old?.was || [], name: String(profile.name || '').slice(0, 80) };
      });
    }
  } else if (!['see', 'approve', 'unapprove'].includes(what)) throw new Problem(400, 'unknown', 'That is not something this page can do.');

  const book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
  const files = [1, 2].map((n) => `allowances-${month}-${n}`); const kept = files[half - 1];
  const docs = await loadMany(env, ['allowances', ...files]);
  const set = { ...BLANK, ...(docs.allowances || {}) };
  const turns = Object.fromEntries((await readMonth(env, month, book.rules)).map((p) => [p.uid, p.turns]));
  const gave = docs[files[0]]?.at ? Object.fromEntries(docs[files[0]].rows.map((r) => [r.uid, r])) : null;
  // For those given units before these things were noted: they began when they went on the register, for the hours they keep now.
  const all = Object.entries(set.people).map(([uid, p]) => [uid, { ...p, since: p.since || book.marked[uid], hours: p.hours === undefined ? hoursKept(book, uid) : p.hours, was: p.was || [] }]);
  const due = (n) => all.filter(([uid, p]) => begunBy(p, month, n) || (turns[uid] || []).some((t) => halfOf(t.at) <= n));
  const nobody = !gave && !due(1).length; // everybody began after the 15th, so there is no first payment to wait for
  const rows = due(half).map(([uid, p]) => ({ uid, name: p.name, pray: p.pray, fixed: p.fixed, group: p.group, hours: p.hours, was: p.was, ...work(p, turns[uid] || [], month, half, set, gave ? gave[uid] || null : undefined) })).sort((a, b) => a.name.localeCompare(b.name));
  let approved = docs[kept]?.at ? docs[kept] : null;
  const over = (n) => month < current || (n === 1 && month === current && halfOf(now.toISOString()) === 2);
  if (what === 'approve' && !approved) {
    if (!over(half) || book.closing.some((c) => c.at.slice(0, 7) === month && halfOf(c.at) === half)) throw no('A payment can be approved once its days are over and the last prayer time is written up.');
    if (set.unit && all.length && !rows.length) throw no('Nobody had begun to serve by then, so there is nothing to approve.');
    if (!set.unit || !rows.length) throw no('Please set the value of a unit and give people their units first.');
    if (half === 2 && !gave && !nobody) throw no('Please approve the payment for the 1st to the 15th first. This one is worked out from it.');
    approved = { at: now.toISOString(), by: who.uid, unit: set.unit, currency: set.currency, rate: set.rate, rows: rows.map(({ name, ...r }) => r) };
    await change(env, kept, {}, (d) => { if (d.at) { approved = d; return false; } Object.assign(d, approved); });
  } else if (what === 'unapprove' && approved) {
    if (half === 1 && docs[files[1]]?.at) throw no('The payment for the rest of this month was worked out from this one. Please take back that approval first.');
    await change(env, kept, {}, (d) => { for (const k of Object.keys(d)) delete d[k]; });
    approved = null;
  }
  const { people, ...settings } = set;
  const names = approved ? (await loadMany(env, ['register-names']))['register-names']?.all || {} : {};
  return {
    month, half, over: over(half), settings,
    halves: [1, 2].map((n) => ((n === half ? approved : docs[files[n - 1]]?.at) ? 'approved' : !over(n) ? 'open' : all.length && !due(n).length ? 'none' : 'waiting')),
    marked: Object.keys(book.marked),
    people: Object.entries(people).map(([uid, { was, since, ...p }]) => ({ uid, ...p })),
    approved: approved ? { at: approved.at, unit: approved.unit, currency: approved.currency, rate: approved.rate } : null,
    rows: approved ? approved.rows.map((r) => ({ ...r, name: people[r.uid]?.name || names[r.uid]?.name || 'Former member' })) : rows,
  };
}

/** Somebody is deleting their account: their name and units go. An approved payment keeps its figures without a name. */
export const forgetAllowance = (env, uid) => change(env, 'allowances', BLANK, (a) => (a.people[uid] ? delete a.people[uid] : false));
