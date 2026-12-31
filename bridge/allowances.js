/**
 * Allowances: what a month of the register comes to, for the people an administrator has given units.
 *
 *   POST /allowances   administrators only: the month worked out, the settings, each person's units, and approval
 *
 * Nothing is paid from here, and no amount is written in this code: the value of a unit, the exchange rate and
 * everybody's units are kept in altar/allowances, which only the bridge can read. An approved month is kept as it
 * stood, in altar/allowances-2027-01, so that a later correction or a new rate does not change it.
 *
 * A person has units that follow attendance, shared equally over the prayer times of a full month, and units that are
 * always given. A full month is every weekday, every Saturday and Sunday, or every day of that month (in GMT, like the
 * watches), so somebody who begins half way through is given half.
 */
import { Problem, getDoc, load, loadMany, change } from './store.js';
import { readMonth, whole } from './register.js';

const GROUPS = { weekdays: [1, 2, 3, 4, 5], weekend: [6, 0], daily: [0, 1, 2, 3, 4, 5, 6] };
export const BLANK = { unit: 0, currency: 'USD', rate: 1, late: 100, excused: 0, people: {} }; // late and excused: per cent of a prayer time
const no = (message) => new Problem(409, 'not-possible', message);
const number = (v, min, max) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw no(`Please give a number from ${min} to ${max}.`); return Math.round(n * 100) / 100; };

/** How many prayer times a full month has for a group. */
export function full(month, group) {
  const [y, m] = month.split('-').map(Number); let n = 0;
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) if (GROUPS[group].includes(d.getUTCDay())) n++;
  return n;
}

/** One person's month. A prayer time left out for everyone (the room was down) is taken out of the full month too. */
export function work(p, turns, month, set) {
  const n = { present: 0, late: 0, absent: 0, excused: 0, skip: 0 }; for (const t of turns) n[t.state]++;
  const times = Math.max(0, full(month, p.group) - n.skip);
  const kept = n.present + (n.late * set.late) / 100 + (n.excused * set.excused) / 100;
  const units = p.fixed + (times ? p.pray * Math.min(1, kept / times) : 0);
  const amount = Math.round(units * set.unit);
  return { ...n, times, units: Math.round(units * 100) / 100, amount, dollars: Math.round((amount / set.rate) * 100) / 100 };
}

export async function allowancesFor(env, who, body, BOOK, now) {
  const what = String(body.do || 'see'); const current = now.toISOString().slice(0, 7);
  const month = /^20\d\d-(0[1-9]|1[0-2])$/.test(body.month) ? body.month : current;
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
      await change(env, 'allowances', BLANK, (a) => { a.people[body.uid] = { ...next, name: String(profile.name || '').slice(0, 80) }; });
    }
  } else if (!['see', 'approve', 'unapprove'].includes(what)) throw new Problem(400, 'unknown', 'That is not something this page can do.');

  const book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
  const kept = `allowances-${month}`;
  const docs = await loadMany(env, ['allowances', kept]);
  const set = { ...BLANK, ...(docs.allowances || {}) };
  const turns = Object.fromEntries((await readMonth(env, month, book.rules)).map((p) => [p.uid, p.turns]));
  const rows = Object.entries(set.people).map(([uid, p]) => ({ uid, name: p.name, pray: p.pray, fixed: p.fixed, group: p.group, ...work(p, turns[uid] || [], month, set) })).sort((a, b) => a.name.localeCompare(b.name));
  let approved = docs[kept]?.at ? docs[kept] : null;
  if (what === 'approve' && !approved) {
    if (month >= current || book.closing.some((c) => c.at.slice(0, 7) === month)) throw no('A month can be approved once it is over and its last prayer time is written up.');
    if (!set.unit || !rows.length) throw no('Please set the value of a unit and give people their units first.');
    approved = { at: now.toISOString(), by: who.uid, unit: set.unit, currency: set.currency, rate: set.rate, rows: rows.map(({ name, ...r }) => r) };
    await change(env, kept, {}, (d) => { if (d.at) { approved = d; return false; } Object.assign(d, approved); });
  } else if (what === 'unapprove' && approved) {
    await change(env, kept, {}, (d) => { for (const k of Object.keys(d)) delete d[k]; });
    approved = null;
  }
  const { people, ...settings } = set;
  const names = approved ? (await loadMany(env, ['register-names']))['register-names']?.all || {} : {};
  return {
    month, over: month < current, settings, marked: Object.keys(book.marked),
    people: Object.entries(people).map(([uid, p]) => ({ uid, ...p })),
    approved: approved ? { at: approved.at, unit: approved.unit, currency: approved.currency, rate: approved.rate } : null,
    rows: approved ? approved.rows.map((r) => ({ ...r, name: people[r.uid]?.name || names[r.uid]?.name || 'Former member' })) : rows,
  };
}

/** Somebody is deleting their account: their name and units go. An approved month keeps its figures without a name. */
export const forgetAllowance = (env, uid) => change(env, 'allowances', BLANK, (a) => (a.people[uid] ? delete a.people[uid] : false));
