/**
 * The prayer altar: prayer day and night, kept by members in weekly watches, each led by one of our pastors.
 *
 *   POST /altar      the timetable, and everything done to it: choosing, changing and giving up a watch, naming
 *                    leaders, notices, and opening each part to every member. Body: { do: '...', ... }
 *   POST /host-key   the room's host key in Zoom: entered by an administrator, shown to the leader on duty
 *   POST /requests   prayer requests: ask, approve, "I prayed", answered
 *   POST /device     this phone or browser wants reminders, or no longer does
 *   POST /mail       reminders by email: on or off (mail.js)
 *   GET  /watch      which watches somebody has promised to keep, for the public prayer clock: no names, no numbers
 *   POST /care-desk  what visitors have sent us, for administrators (care.js)
 *   every 2 minutes  reminders before a watch, the empty-room alert, and sending whatever is waiting to be sent
 *
 * The timetable is ONE document, altar/book, holding a JSON text. Every change reads it, changes it and writes it back
 * only if nobody else has written in between, so two people can never take the same last place, and a switch between
 * two members happens for both or for neither. Members never read the document: the bridge tells each person only what
 * is theirs to know. (As plain text it also costs one read and stays clear of Firestore's limit on indexed fields.)
 *
 * A watch is named by its day and hour in universal time: "1-03" is Monday 03:00 GMT. The page shows local time.
 */
import { Problem, getDoc, load, change, cached } from './store.js';
import { RULES, begun, recheck, expected, noteExpected, keepRegister, clearRegister, registerFor, forgetRegister } from './register.js';
import { allowancesFor, forgetAllowance } from './allowances.js';
import { claimsFor, forgetClaim, partnersIn } from './claims.js';
import { mailFor, queueMail, sendMail, forgetMail } from './mail.js';
import { careDesk, tidyCare } from './care.js';
import { partFrom, hoursOf, sameHours, setPart, tidyParts, fitPart } from './hours.js';

const HOUR = 3600e3;
const LENGTHS = [1, 2, 3, 4, 6];
const KEEP_DAYS = 30; // how long a prayer request stays up
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/ +/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const whole = (v, min, max, otherwise) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : otherwise; };
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
const bad = (message, code = 'not-possible') => new Problem(409, code, message);

// ---- the timetable ------------------------------------------------------------------------------------------------

export const BOOK = {
  length: 3, first: 0, places: 20, most: 5, // hours in a watch, the hour (GMT) at which the first watch of a day starts, places in a watch, watches one member may hold
  open: false, requestsOpen: false, guideOpen: false, // each part is for administrators only until one of them opens it
  leadersOpen: false, // pastors may see the timetable and offer to lead, before it is open to every member
  slots: {}, // by watch: { leader, leaderName, name, places, offers: [{ uid, name, days }] }
  people: {}, // by account: { name, country, slots, part: { watch: [from, to] } (hours.js), wants: [{ from, to, at, part }], away: { watch: start }, noted: { watch: when they told us }, news: [] }
  alert: [], // accounts to tell when the room is empty
  out: [], // messages waiting to be sent to phones
  mail: [], // watches whose reminders are waiting to be sent by email: [{ to, at }]
  reminded: '', alerted: '', cleaned: '',
  marked: {}, rules: RULES, frozen: '', closing: [], // the register (register.js): who is on it and since when, its rules, the last watch begun, and those not yet written up
};
const slotIds = ({ length, first }) => Array.from({ length: 7 * (24 / length) }, (_, i) => `${Math.floor((i * length) / 24)}-${String(((i * length) % 24) + first).padStart(2, '0')}`);
const isSlot = (book, id) => typeof id === 'string' && /^[0-6]-\d\d$/.test(id) && Number(id.slice(2)) < 24 && Number(id.slice(2)) % book.length === book.first;

/** When a watch next starts; given its length, the start of the one going on now counts, also when it began before midnight. */
export function nextStart(id, now, length = 0) {
  const d = new Date(now); d.setUTCHours(Number(id.slice(2)), 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((Number(id[0]) - d.getUTCDay() + 7) % 7) - 7);
  while (+d + length * HOUR <= +now) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}
/** The watch that starts at this moment. */
const slotAt = (d) => `${d.getUTCDay()}-${String(d.getUTCHours()).padStart(2, '0')}`;

/**
 * A team is the same hour on several days: Monday to Friday, Saturday and Sunday, or every day. A team is only a way of
 * choosing: what is kept is still one watch for each day. Days are days of universal time, like the watches.
 */
const TEAMS = { weekdays: [1, 2, 3, 4, 5], weekend: [6, 0], daily: [1, 2, 3, 4, 5, 6, 0] };
const teamOf = (body, key = 'days') => (Object.hasOwn(TEAMS, String(body[key])) ? body[key] : key === 'days' && body.daily === true ? 'daily' : undefined);
export const watches = (slot, days) => (days ? TEAMS[days].map((d) => `${d}-${slot.slice(2)}`) : [slot]);

const taken = (book) => { const n = {}; for (const p of Object.values(book.people)) for (const s of p.slots) n[s] = (n[s] || 0) + 1; return n; };
const placesIn = (book, id) => book.slots[id]?.places || book.places;
const person = (book, uid, profile) => {
  const p = book.people[uid] || (book.people[uid] = { slots: [], wants: [], away: {}, news: [] });
  if (profile) { p.name = text(profile.name, 80); p.country = text(profile.country, 60); }
  return p;
};
/** Forget people who hold, want and are owed nothing. */
function tidy(book) {
  for (const p of Object.values(book.people)) tidyParts(p);
  for (const [uid, p] of Object.entries(book.people)) if (!p.slots.length && !p.wants.length && !p.news.length && !Object.keys(p.away).length) delete book.people[uid];
  for (const [id, s] of Object.entries(book.slots)) if (!s.leader && !s.name && !s.places && !s.offers?.length) delete book.slots[id];
}
function tell(book, uid, news) {
  const p = person(book, uid);
  p.news = [...p.news, news].slice(-5);
  book.out.push({ to: [uid], ...news, until: new Date(Date.now() + 12 * HOUR).toISOString() });
}
const swap = (p, from, to, part) => { p.slots = [...p.slots.filter((s) => s !== from), to].sort(); setPart(p, to, part); if (from) delete p.away[from]; p.wants = p.wants.filter((w) => w.to !== to && !(from && w.from === from)); };

/**
 * Give places to those waiting, first come first served, until nothing more can move: into a free place, or by
 * exchanging two members who each want the other's watch. Everyone keeps the watch they have until then.
 */
export function settle(book) {
  const moved = [];
  const leads = (uid) => Object.entries(book.slots).filter(([, s]) => s.leader === uid).map(([id]) => id);
  // A place may come free long after it was asked for, so the rules are looked at again: one watch for those on the register, and weekdays or the weekend.
  const refused = ({ uid, p, from, to }) => { const have = [...p.slots, ...leads(uid)]; return (!from && Boolean(book.marked?.[uid]) && have.length > 0) || mixed([...have.filter((id) => id !== from), to]); };
  for (let again = true; again;) {
    again = false;
    const n = taken(book);
    const waiting = Object.entries(book.people).flatMap(([uid, p]) => p.wants.map((w) => ({ uid, p, ...w }))).sort((a, b) => a.at - b.at);
    for (const w of waiting) {
      if ((w.from && !w.p.slots.includes(w.from)) || w.p.slots.includes(w.to) || book.slots[w.to]?.leader === w.uid || refused(w)) { w.p.wants = w.p.wants.filter((x) => x.to !== w.to); again = true; break; } // no longer makes sense
      if ((n[w.to] || 0) < placesIn(book, w.to)) {
        if (!w.from && w.p.slots.length >= book.most) continue;
        swap(w.p, w.from, w.to, w.part); moved.push({ uid: w.uid, from: w.from, to: w.to, hours: w.part }); again = true; break;
      }
      const other = w.from && waiting.find((x) => x.uid !== w.uid && x.from === w.to && x.to === w.from && x.p.slots.includes(x.from) && !w.p.slots.includes(x.from) && !x.p.slots.includes(w.from) && !refused(x));
      if (other) {
        swap(w.p, w.from, w.to, w.part); swap(other.p, other.from, other.to, other.part);
        moved.push({ uid: w.uid, from: w.from, to: w.to, hours: w.part }, { uid: other.uid, from: other.from, to: other.to, hours: other.part }); again = true; break;
      }
    }
  }
  return moved;
}

/** When each person prays, as it stands: to see afterwards for whom it has changed. */
function timesOf(book) {
  const all = {}; const add = (uid, id, [a, b]) => { (all[uid] = all[uid] || []).push(`${id[0]} ${Number(id.slice(2)) + a}-${Number(id.slice(2)) + b}`); };
  for (const [uid, p] of Object.entries(book.people)) for (const id of p.slots) add(uid, id, hoursOf(p, id, book.length));
  for (const [id, s] of Object.entries(book.slots)) if (s.leader) add(s.leader, id, [0, book.length]);
  return Object.fromEntries(Object.entries(all).map(([uid, x]) => [uid, x.sort().join()]));
}

/**
 * Change how long a watch lasts, or the hour the first one starts. With another length everybody goes to the watch that
 * covers the hour they begin at now; when only the start moves, every watch moves with its people. Both stay on their
 * day (in GMT), and whoever now prays at another time is told.
 */
function relength(book, length, first, now) {
  const old = book.first; const was = book.length; const before = timesOf(book);
  const to = (id, after = 0) => { // `after`: the hour of the watch at which somebody begins
    const h = Number(id.slice(2)); const at = was === length ? h - old + first : Math.max(0, Math.floor((Math.min(23, h + after) - first) / length)) * length + first;
    return `${id[0]}-${String(at).padStart(2, '0')}`;
  };
  const slots = {}; const heads = {};
  for (const [id, s] of Object.entries(book.slots)) if (s.leader) (heads[to(id)] = heads[to(id)] || new Set()).add(s.leader);
  if (Object.values(heads).some((x) => x.size > 1)) throw bad('Some watches that would become one have different leaders. Please take one of the two leaders off first, then change the length.');
  for (const [id, s] of Object.entries(book.slots).sort()) { const t = to(id); slots[t] = slots[t] ? { ...s, ...slots[t] } : s; }
  book.slots = slots; book.length = length; book.first = first;
  // Somebody's hours stay the same hours of the day when the length changes, and the same part of the watch when only the start moves.
  const fit = (id, part) => part && (was === length ? part : fitPart(part, Number(id.slice(2)) - Number(to(id, part[0]).slice(2)), length));
  for (const [uid, p] of Object.entries(book.people)) {
    const mine = (id) => to(id, p.part?.[id]?.[0]); const all = {};
    for (const id of p.slots) { const t = mine(id); const x = fit(id, p.part?.[id]) || [0, length]; all[t] = all[t] ? [Math.min(all[t][0], x[0]), Math.max(all[t][1], x[1])] : x; } // two times that are now in one watch: from the first to the last
    p.slots = Object.keys(all).sort(); const had = p.part; p.part = {}; for (const [t, x] of Object.entries(all)) setPart(p, t, x[1] - x[0] === length ? undefined : x);
    p.slots = p.slots.filter((id) => slots[id]?.leader !== uid);
    const told = Object.entries(p.away).filter(([, at]) => new Date(at) > now); const noted = p.noted || {}; p.away = {}; p.noted = {}; // what they have told us still stands
    for (const [id, at] of told) { const d = new Date(at); const t = to(id, had?.[id]?.[0]); d.setUTCHours(Number(t.slice(2))); p.away[t] = d.toISOString(); if (noted[id]) p.noted[t] = noted[id]; }
    p.wants = p.wants.map((w) => ({ ...w, from: w.from && to(w.from), to: to(w.to, w.part?.[0]), part: fit(w.to, w.part) })).filter((w, i, all) => w.from !== w.to && !p.slots.includes(w.to) && all.findIndex((x) => x.to === w.to) === i);
  }
  for (const [uid, x] of Object.entries(timesOf(book))) if (before[uid] !== x) tell(book, uid, { kind: 'shifted' });
}

const isPastor = (profile) => ['Pastor', 'Head of ministry'].includes(profile.role) || (profile.teams || []).includes('pastors');
async function isAdmin(env, who) {
  try { return Boolean(await getDoc(env, `admins/${encodeURIComponent(String(who.profile.email).toLowerCase())}`, who.token)); } catch { return false; }
}

/** Who sees the timetable: everybody once it is open, pastors when it is open to them, and always anyone who has been given a time. */
const sees = (book, { uid, profile, admin }) => admin || book.open || (book.leadersOpen && isPastor(profile)) || Object.values(book.slots).some((s) => s.leader === uid) || Boolean(book.people[uid]?.slots.length);

/** Somebody on the register who has their watch keeps that one only: an administrator gave it, and an administrator changes it. */
const settled = (book, { uid, admin }) => !admin && Boolean(book.marked[uid]) && (Boolean(book.people[uid]?.slots.length) || Object.values(book.slots).some((s) => s.leader === uid));

/** One set of people keeps Monday to Friday and another Saturday and Sunday (days of universal time): does this person choose both? */
const weekend = (id) => id[0] === '0' || id[0] === '6';
const mixed = (ids) => ids.some(weekend) && !ids.every(weekend);
function bothSets(book, uid) {
  const p = book.people[uid]; if (!p) return false;
  const have = [...p.slots, ...Object.entries(book.slots).filter(([, s]) => s.leader === uid).map(([id]) => id)];
  return mixed(have) || mixed([...have.filter((id) => !p.wants.some((w) => w.from === id)), ...p.wants.map((w) => w.to)]) || p.wants.some((w) => mixed([...have.filter((id) => id !== w.from), w.to])); // what they are waiting for counts as if it had come
}

/** What one person may see: the timetable without names, their own watches, and the people in a watch they lead. */
function view(book, notices, { uid, profile, admin }, now, partners = new Set()) {
  const base = { admin, open: book.open, requestsOpen: book.requestsOpen, guideOpen: book.guideOpen, leadersOpen: book.leadersOpen, notices: (notices?.list || []).filter((x) => new Date(x.until) > now).map(({ id, title, text: t, at }) => ({ id, title, text: t, at })) };
  if (!sees(book, { uid, profile, admin })) return base;
  const n = taken(book);
  const waits = {}; for (const p of Object.values(book.people)) for (const w of p.wants) waits[w.to] = (waits[w.to] || 0) + 1;
  const me = book.people[uid] || { slots: [], wants: [], away: {}, news: [] };
  const awayFrom = (p, id) => Boolean(p.away[id] && p.away[id] === nextStart(id, now, book.length).toISOString());
  const inSlot = (id) => Object.entries(book.people).filter(([, p]) => p.slots.includes(id)).map(([who, p]) => ({ ...(admin ? { uid: who } : {}), name: p.name, country: p.country, hours: p.part?.[id], partner: partners.has(who) || undefined, away: awayFrom(p, id) || undefined })).sort((a, b) => a.name.localeCompare(b.name));
  const ids = slotIds(book);
  return {
    ...base, length: book.length, first: book.first, places: book.places, most: book.most, pastor: isPastor(profile), joining: book.open || admin, settled: settled(book, { uid, admin }) || undefined,
    slots: ids.map((id) => {
      const s = book.slots[id] || {};
      const filled = prayedAt(book, id); // said only when somebody prays at some of the hours and nobody at the others
      return { id, n: n[id] || 0, filled: filled.length && filled.length < book.length ? filled : undefined, places: placesIn(book, id), waiting: waits[id] || undefined, leader: s.leaderName || undefined, name: s.name || undefined, offered: s.offers?.some((o) => o.uid === uid) || undefined, ...(admin ? { own: s.places, leaderId: s.leader || undefined, offers: s.offers?.length ? s.offers : undefined, people: inSlot(id) } : {}) };
    }),
    mine: me.slots.filter((id) => ids.includes(id)).map((id) => ({ id, hours: me.part?.[id], away: awayFrom(me, id) || undefined })),
    wants: me.wants.map(({ from, to, part }) => ({ from: from || undefined, to, hours: part })), news: me.news.map(({ about, ...n }) => n),
    leads: ids.filter((id) => book.slots[id]?.leader === uid).map((id) => ({ id, away: awayFrom(me, id) || undefined, people: inSlot(id) })),
    ...(admin ? { alertMe: book.alert.includes(uid) } : {}),
  };
}

// What a member may do. Each changes the book and returns nothing, or false when there is nothing to change.
const MEMBER = {
  take(book, { uid, profile }, { slot, hours }) {
    const part = partFrom(hours, book.length); const p = person(book, uid, profile);
    if (p.slots.includes(slot) || book.slots[slot]?.leader === uid) throw bad('You already have that watch.');
    if (p.slots.length >= book.most) throw bad(`You can hold ${book.most} ${book.most === 1 ? 'watch' : 'watches'} at a time. Change one you have, or give one up first.`);
    if ((taken(book)[slot] || 0) >= placesIn(book, slot)) throw bad('That watch has just filled up. Choose another, or wait for a place in it.', 'full');
    swap(p, null, slot, part);
  },
  /**
   * Take the same hours on all the days of a team, in place of what is given up (`from`, on `fromDays`): all of it, or
   * none. For days they already have it changes only the hours.
   */
  join(book, { uid, profile }, body) {
    const part = partFrom(body.hours, book.length); const p = person(book, uid, profile);
    const given = body.from ? watches(body.from, teamOf(body, 'fromDays')).filter((id) => p.slots.includes(id)) : [];
    if (body.from && !given.length) throw bad('You no longer have the time you are changing from.');
    const kept = p.slots.filter((id) => !given.includes(id));
    const added = watches(body.slot, teamOf(body)).filter((id) => !kept.includes(id) && book.slots[id]?.leader !== uid);
    const team = watches(body.slot, teamOf(body)).filter((id) => book.slots[id]?.leader !== uid); const other = team.some((id) => p.slots.includes(id) && !sameHours(p.part?.[id], part));
    if (!other && (!added.length || added.every((id) => given.includes(id)) && added.length === given.length)) throw bad('You already have that time.');
    if (kept.length + added.length > book.most) throw bad(`You can hold ${book.most} ${book.most === 1 ? 'watch' : 'watches'} a week, and this would make ${kept.length + added.length}. Change the time you have, or give it up first.`);
    const n = taken(book);
    if (added.some((id) => !given.includes(id) && (n[id] || 0) >= placesIn(book, id))) throw bad('That time is full on one or more of those days. Choose another time, or choose single days.', 'full');
    for (const id of given) if (!added.includes(id)) delete p.away[id];
    p.slots = [...kept, ...added].sort(); for (const id of team) setPart(p, id, part);
    p.wants = p.wants.filter((w) => !added.includes(w.to) && !(w.from && !p.slots.includes(w.from)));
  },
  leave(book, { uid }, body) {
    const p = book.people[uid]; const ids = watches(body.slot, teamOf(body)).filter((id) => p?.slots.includes(id));
    if (!ids.length) return false;
    p.slots = p.slots.filter((s) => !ids.includes(s)); for (const id of ids) delete p.away[id];
    p.wants = p.wants.filter((w) => !ids.includes(w.from));
  },
  /** Change one watch for another: at once when there is room, otherwise when a place comes free. */
  move(book, { uid, profile }, { from, slot, hours }) {
    const part = partFrom(hours, book.length); const p = person(book, uid, profile);
    if (!p.slots.includes(from)) throw bad('You no longer have the watch you are changing from.');
    if (p.slots.includes(slot) || book.slots[slot]?.leader === uid) throw bad('You already have that watch.');
    p.wants = [...p.wants.filter((w) => w.from !== from && w.to !== slot), { from, to: slot, at: Date.now(), ...(part ? { part } : {}) }];
  },
  /** Wait for a place in a full watch, in addition to what they have. */
  wait(book, { uid, profile }, { slot, hours }) {
    const part = partFrom(hours, book.length); const p = person(book, uid, profile);
    if (p.slots.includes(slot) || book.slots[slot]?.leader === uid) throw bad('You already have that watch.');
    if (p.slots.length + p.wants.filter((w) => !w.from && w.to !== slot).length >= book.most) throw bad(`You can hold ${book.most} ${book.most === 1 ? 'watch' : 'watches'} at a time. To change one you have, press Change beside it.`);
    p.wants = [...p.wants.filter((w) => w.to !== slot), { from: null, to: slot, at: Date.now(), ...(part ? { part } : {}) }];
  },
  unwait(book, { uid }, { slot }) {
    const p = book.people[uid];
    if (!p) return false;
    p.wants = p.wants.filter((w) => w.to !== slot);
  },
  away(book, { uid, profile }, { slot, on }, now) {
    if (!book.people[uid]?.slots.includes(slot) && book.slots[slot]?.leader !== uid) throw bad('You do not have that watch.');
    const p = person(book, uid, profile); p.noted = p.noted || {};
    const start = nextStart(slot, now, book.length).toISOString();
    if (!on) { delete p.away[slot]; delete p.noted[slot]; } else if (p.away[slot] !== start) { p.away[slot] = start; p.noted[slot] = now.toISOString(); }
  },
  offer(book, { uid, profile }, body) {
    const { slot, on } = body; const days = teamOf(body);
    if (on && !isPastor(profile)) throw bad('Watches are led by our pastors and heads of ministry. If you are one, say so in your profile first.');
    const ids = watches(slot, days).filter((id) => !on || !book.slots[id]?.leader);
    if (!ids.length) throw bad('That watch already has a leader.');
    for (const id of ids) {
      const s = book.slots[id] || (book.slots[id] = {});
      s.offers = (s.offers || []).filter((o) => o.uid !== uid);
      if (on) s.offers.push({ uid, name: text(profile.name, 80), days });
    }
  },
  seen(book, { uid }) { const p = book.people[uid]; if (!p?.news.length) return false; p.news = []; },
};

const ADMIN = {
  settings(book, who, { length, first, places, most }, now) {
    const hours = Number(length);
    if (!LENGTHS.includes(hours)) throw bad('A watch can last 1, 2, 3, 4 or 6 hours.');
    const start = first === undefined ? book.first % hours : Number(first);
    if (!Number.isInteger(start) || start < 0 || start >= hours) throw bad('Please choose when the watches start from the list.');
    if (hours !== book.length || start !== book.first) {
      const was = begun(book, now); const key = was.toISOString();
      if (book.frozen !== key) book.closing.push({ at: key, len: book.length, who: expected(book, was) });
      relength(book, hours, start, now);
      // The watch going on now counts for nobody, and is taken out of their full month too.
      const cut = book.closing.filter((c) => +new Date(c.at) + c.len * HOUR > +now); for (const c of cut) c.skip = true;
      const begins = begun(book, now); book.frozen = begins.toISOString();
      const who = expected(book, begins); for (const c of cut) for (const uid of Object.keys(c.who)) delete who[uid];
      const same = cut.find((c) => c.at === book.frozen);
      if (same) Object.assign(same.who, who); else if (Object.keys(who).length) book.closing.push({ at: book.frozen, len: hours, who, skip: true });
      book.closing = book.closing.filter((c) => Object.keys(c.who).length);
    }
    book.places = whole(places, 1, 100, book.places); book.most = whole(most, 1, 14, book.most);
  },
  open(book, who, { part, on }) {
    const key = { altar: 'open', requests: 'requestsOpen', guide: 'guideOpen', leaders: 'leadersOpen' }[part];
    if (!key) throw bad('There is no such part.');
    book[key] = on === true;
  },
  slot(book, who, body) {
    const { slot, name, places } = body;
    for (const id of watches(slot, teamOf(body))) {
      const s = book.slots[id] || (book.slots[id] = {});
      s.name = text(name, 60).replace(/\n/g, ' ') || undefined;
      s.places = places === '' || places == null ? undefined : whole(places, 1, 100, undefined);
    }
  },
  /** Name a leader, or none. With `offered`, only for the days they offered and nobody else has been given since. */
  leader(book, who, body, now, chosen) {
    const { slot } = body; const days = teamOf(body);
    const ids = watches(slot, days).filter((id) => !(body.offered === true && chosen) || (!book.slots[id]?.leader && book.slots[id]?.offers?.some((o) => o.uid === chosen.uid)));
    if (!ids.length) throw bad('That offer is no longer there. Please look again.');
    for (const id of ids) {
      const s = book.slots[id] || (book.slots[id] = {});
      if (!chosen) { delete s.leader; delete s.leaderName; continue; }
      if (s.leader === chosen.uid) continue;
      s.leader = chosen.uid; s.leaderName = text(chosen.name, 80); s.offers = (s.offers || []).filter((o) => o.uid !== chosen.uid);
      const p = book.people[chosen.uid];
      if (p) { p.slots = p.slots.filter((x) => x !== id); p.wants = p.wants.filter((w) => w.to !== id && w.from !== id); delete p.away[id]; } // the leader does not use one of the places
    }
    if (chosen) tell(book, chosen.uid, { kind: 'leader', slot: ids.includes(slot) ? slot : ids[0], days: ids.length === watches(slot, days).length ? days : undefined });
  },
  refuse(book, who, body) { for (const id of watches(body.slot, teamOf(body))) { const s = book.slots[id]; if (s) s.offers = (s.offers || []).filter((o) => o.uid !== body.uid); } },
  drop(book, who, body) {
    const { slot, uid } = body; const days = teamOf(body); const hours = book.people[uid]?.part?.[slot];
    if (MEMBER.leave(book, { uid }, { slot, days }) === false) return false;
    tell(book, uid, { kind: 'removed', slot, days, hours });
  },
  alert(book, { uid }, { on }) { book.alert = [...book.alert.filter((x) => x !== uid), ...(on ? [uid] : [])]; },
};

/** Give somebody one time, to lead or to pray, in place of any they have: an administrator has confirmed what they asked for. */
function place(book, admin, { uid, profile, slot, days, leads, partner, hours }, now) {
  const ids = watches(slot, days);
  for (const [id, s] of Object.entries(book.slots)) if (s.leader === uid && !(leads && ids.includes(id))) { delete s.leader; delete s.leaderName; }
  const p = person(book, uid, profile); const had = p.slots; const part = leads ? undefined : partFrom(hours, book.length); const other = !sameHours(p.part?.[slot], part);
  p.wants = []; p.slots = leads ? [] : [...ids].sort(); p.part = {}; if (!leads) for (const id of ids) setPart(p, id, part); for (const id of Object.keys(p.away)) if (!ids.includes(id)) delete p.away[id];
  if (leads) ADMIN.leader(book, admin, { slot, days }, now, { uid, name: profile.name });
  else if (other || ids.some((id) => !had.includes(id))) {
    tell(book, uid, { kind: 'placed', slot, days, hours: part });
    if (partner) for (const leader of new Set(ids.map((id) => book.slots[id]?.leader).filter(Boolean))) tell(book, leader, { kind: 'partner', name: text(profile.name, 80), about: uid, slot, days, hours: part });
  }
  for (const m of settle(book)) tell(book, m.uid, { kind: 'moved', from: m.from || undefined, slot: m.to, hours: m.hours });
  tidy(book);
}

/** Is this person the leader of the watch going on now, or of one that starts within ten minutes? */
const HANDOVER = 10 * 60e3;
export async function onDuty(env, uid, now = new Date()) {
  const book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
  return slotIds(book).some((id) => book.slots[id]?.leader === uid && +nextStart(id, now, book.length) - HANDOVER <= +now);
}

/**
 * POST /host-key: with the host key somebody in the meeting becomes its host in Zoom and can mute people. Zoom no longer
 * tells programs the key, so an administrator types it in once. It is kept in altar/hostkey, which only the bridge can
 * read; it is given to the leader on duty and to nobody else, and never put in an error or a log.
 */
export async function hostKey(env, who, body, now = new Date()) {
  const what = String(body?.do || 'show');
  if (what === 'show') {
    if (!(await onDuty(env, who.uid, now))) throw new Problem(403, 'not-on-duty', 'The host key is shown only to the leader of a prayer watch, from ten minutes before it starts until it ends.');
    const key = (await load(env, 'hostkey')).data?.key;
    if (!key) throw bad('The host key has not been entered yet. Please ask an administrator.', 'no-key');
    return { key };
  }
  if (!(await isAdmin(env, who))) throw new Problem(403, 'admins', 'Only administrators can do that.');
  if (what === 'state') { const d = (await load(env, 'hostkey')).data; return { saved: Boolean(d?.key), at: d?.key ? d.at : undefined }; }
  if (what !== 'save' && what !== 'remove') throw new Problem(400, 'unknown', 'That is not something this page can do.');
  const key = what === 'save' ? String(body.key || '').replace(/\s+/g, '') : '';
  if (what === 'save' && !/^\d{6,10}$/.test(key)) throw bad('A host key is six to ten digits. You will find it on your Zoom profile page.');
  await change(env, 'hostkey', {}, (d) => { d.key = key; d.at = now.toISOString(); });
  return { saved: Boolean(key), at: key ? now.toISOString() : undefined };
}

/** POST /claims */
export async function claims(env, who, body, now = new Date()) {
  who.admin = await isAdmin(env, who);
  return claimsFor(env, who, body, { BOOK, isSlot, watches, place }, now);
}

/** POST /care-desk */
export async function desk(env, who, body) { who.admin = await isAdmin(env, who); return careDesk(env, who, body); }

/** The hours of a watch, from its start, at which somebody prays: all of them when it has a leader. `comes`: who is counted. */
function prayedAt(book, id, comes = () => true) {
  const leader = book.slots[id]?.leader; const all = Array.from({ length: book.length }, (_, h) => h);
  if (leader && comes(leader)) return all;
  const there = Object.entries(book.people).filter(([uid, p]) => p.slots.includes(id) && comes(uid)).map(([, p]) => hoursOf(p, id, book.length));
  return all.filter((h) => there.some(([a, b]) => a <= h && h < b));
}
/** GET /watch: the hours of the week ("1-14") that somebody has promised and has not said they will miss the next time. */
export const keptHours = (book, now) => slotIds(book).flatMap((id) => {
  const next = nextStart(id, now, book.length); const at = next.toISOString();
  return prayedAt(book, id, (uid) => book.people[uid]?.away?.[id] !== at).map((h) => slotAt(new Date(+next + h * HOUR)));
}).sort();
/** The watches all of whose hours are kept: what pages from before the hours were sent still read. */
export const keptWatches = (book, now) => slotIds(book).filter((id) => {
  const next = nextStart(id, now, book.length).toISOString();
  return prayedAt(book, id, (uid) => book.people[uid]?.away?.[id] !== next).length === book.length;
});
export async function watchClock(env, now = new Date()) {
  return cached('watch', async () => {
    const book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
    return { token: book.open ? { open: true, length: book.length, first: book.first, kept: keptWatches(book, now), hours: keptHours(book, now) } : { open: false }, until: Date.now() + 60e3 };
  });
}

/** POST /mail */
export async function mail(env, who, body) {
  who.admin = await isAdmin(env, who);
  return mailFor(env, who, body);
}

/** POST /altar */
export async function altar(env, who, body, now = new Date()) {
  const what = String(body?.do || 'see');
  who.admin = await isAdmin(env, who);
  let notices = (await load(env, 'notices')).data;
  let book;
  if (what === 'see') book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
  else if (what === 'notice' || what === 'unnotice') {
    if (!who.admin) throw new Problem(403, 'admins', 'Only administrators can do that.');
    const title = text(body.title, 80).replace(/\n/g, ' '); const words = text(body.text, 600);
    if (what === 'notice' && (!title || !words)) throw bad('A notice needs a heading and some words.');
    ({ data: notices } = await change(env, 'notices', { list: [] }, (n) => {
      n.list = n.list.filter((x) => new Date(x.until) > now && !(what === 'unnotice' && x.id === body.id));
      if (what === 'notice') n.list = [{ id: newId(), title, text: words, at: now.toISOString(), until: new Date(+now + whole(body.days, 1, 60, 7) * 24 * HOUR).toISOString() }, ...n.list].slice(0, 10);
    }));
    ({ data: book } = await change(env, 'book', BOOK, (b) => {
      if (what !== 'notice' || body.push !== true) return false;
      b.out.push({ to: 'all', kind: 'notice', title, text: words.slice(0, 180), until: new Date(+now + 12 * HOUR).toISOString() });
    }));
  } else {
    const act = Object.hasOwn(MEMBER, what) ? MEMBER[what] : who.admin && Object.hasOwn(ADMIN, what) ? ADMIN[what] : null;
    if (!act) throw Object.hasOwn(ADMIN, what) ? new Problem(403, 'admins', 'Only administrators can do that.') : new Problem(400, 'unknown', 'That is not something this page can do.');
    let chosen = null;
    if (what === 'leader' && body.uid) {
      if (!/^[A-Za-z0-9]{6,128}$/.test(body.uid)) throw bad('Please choose the leader from the list.');
      chosen = await getDoc(env, `members/${body.uid}`, who.token); // read as the administrator: the bridge itself may not
      if (!chosen) throw bad('That member has deleted their profile.');
      chosen = { uid: body.uid, name: chosen.name };
    }
    ({ data: book } = await change(env, 'book', BOOK, (b) => {
      if (!b.open && !who.admin && !(['offer', 'seen', 'away'].includes(what) && sees(b, who))) throw bad('The prayer altar is not open yet.');
      if (settled(b, who) && (['take', 'join', 'move', 'wait', 'leave'].includes(what) || (what === 'offer' && body.on))) throw bad('You serve on one watch, given by an administrator. To change it, please speak to them.');
      for (const key of ['slot', 'from']) if (body[key] !== undefined && !isSlot(b, body[key])) throw bad('The timetable has changed. Please reload the page and choose again.');
      if (body.slot === undefined && ['take', 'join', 'leave', 'move', 'wait', 'unwait', 'away', 'offer', 'slot', 'leader', 'refuse', 'drop'].includes(what)) throw bad('Please choose a watch.');
      if (act(b, who, body, now, chosen) === false) return false;
      if (['take', 'join', 'move', 'wait'].includes(what) && bothSets(b, who.uid)) throw bad('Weekday watches and weekend watches are kept by different people, so you can choose one or the other. To go over to the other, change or give up the time you have first.');
      if (Object.hasOwn(MEMBER, what)) recheck(b, who.uid, now);
      for (const m of settle(b)) if (!(m.uid === who.uid && (what === 'move' || what === 'wait') && m.to === body.slot)) tell(b, m.uid, { kind: 'moved', from: m.from || undefined, slot: m.to, hours: m.hours });
      tidy(b);
      return true;
    }));
  }
  return view(book, notices, who, now, Object.values(book.slots).some((s) => s.leader === who.uid) ? await partnersIn(env) : undefined);
}

/** POST /register: administrators only. */
export async function register(env, who, body, now = new Date()) {
  if (!(await isAdmin(env, who))) throw new Problem(403, 'admins', 'Only administrators can do that.');
  return registerFor(env, who, body, BOOK, now);
}

/** POST /allowances: administrators only. */
export async function allowances(env, who, body, now = new Date()) {
  if (!(await isAdmin(env, who))) throw new Problem(403, 'admins', 'Only administrators can do that.');
  return allowancesFor(env, who, body, BOOK, now);
}

// ---- prayer requests ----------------------------------------------------------------------------------------------

const PRAYERS = { list: [] };
const ACTIVE = 150; // in all, so that the one document stays small
const mark = (uid) => uid.slice(0, 12); // enough to know who has already pressed the button

function requestsView(all, book, { uid, admin }) {
  const leader = admin || Object.values(book.slots).some((s) => s.leader === uid);
  const list = all.list.filter((r) => r.uid === uid || (r.who === 'leaders' ? leader : r.state === 'shown') || admin);
  return {
    admin, leader, open: book.requestsOpen,
    list: list.map((r) => {
      const mine = r.uid === uid;
      return {
        id: r.id, text: r.text, at: r.at, who: r.who, state: r.state, prayed: r.by.length, mine: mine || undefined, did: r.by.includes(mark(uid)) || undefined,
        name: r.anon && !(admin || (leader && r.who === 'leaders')) && !mine ? undefined : r.name, anon: r.anon || undefined,
        answer: r.answer && (r.answer.ok || mine || admin) ? r.answer : undefined, reported: (admin && r.reports?.length) || undefined,
      };
    }),
  };
}

/** POST /requests */
export async function requests(env, who, body, now = new Date()) {
  const what = String(body?.do || 'see');
  who.admin = await isAdmin(env, who);
  const book = { ...BOOK, ...((await load(env, 'book')).data || {}) };
  if (!book.requestsOpen && !who.admin) throw bad('Prayer requests are not open yet.');
  const leads = who.admin || Object.values(book.slots).some((s) => s.leader === who.uid);
  if (what === 'see') return requestsView((await load(env, 'requests')).data || PRAYERS, book, who);
  let out = null;
  const { data } = await change(env, 'requests', PRAYERS, (all) => {
    out = null;
    const r = all.list.find((x) => x.id === body.id);
    const visible = r && (r.uid === who.uid || who.admin || (r.who === 'leaders' ? leads : r.state === 'shown'));
    if (what === 'ask') {
      const words = text(body.text, 600);
      if (words.length < 5) throw bad('Please write your request first.');
      if (all.list.filter((x) => x.uid === who.uid).length >= 3) throw bad('You have three requests with us already. Mark one as answered, or remove it, before adding another.');
      if (all.list.length >= ACTIVE) throw bad('We have as many requests as we can hold just now. Please try again in a day or two, or bring it to the Prayer Room.');
      all.list.unshift({ id: newId(), uid: who.uid, name: text(who.profile.name, 80), anon: body.anon === true, text: words, who: body.who === 'leaders' ? 'leaders' : 'members', state: body.who === 'leaders' ? 'shown' : 'waiting', at: now.toISOString(), by: [] });
      return true;
    }
    if (!visible) throw bad('That request is no longer here.');
    if (what === 'pray') {
      if (r.uid === who.uid || r.by.includes(mark(who.uid))) return false;
      r.by.push(mark(who.uid)); return true;
    }
    if (what === 'report') { r.reports = [...new Set([...(r.reports || []), mark(who.uid)])]; if (r.who !== 'leaders') r.state = 'waiting'; return true; } // off the page until an administrator has looked
    if (what === 'remove') { if (r.uid !== who.uid && !who.admin) throw bad('Only the person who asked can remove it.'); all.list = all.list.filter((x) => x !== r); return true; }
    if (what === 'answered') {
      if (r.uid !== who.uid) throw bad('Only the person who asked can mark it answered.');
      r.answer = { text: text(body.text, 600), at: now.toISOString(), ok: r.who === 'leaders' || !text(body.text, 600) }; return true; // words are looked at first, like the request
    }
    if (what === 'approve' || what === 'approve-answer') {
      if (!who.admin) throw new Problem(403, 'admins', 'Only administrators can do that.');
      if (what === 'approve') { if (r.state !== 'shown') out = r.uid; r.state = 'shown'; r.reports = []; r.shownAt = r.shownAt || now.toISOString(); } else if (r.answer) r.answer.ok = true;
      return true;
    }
    throw new Problem(400, 'unknown', 'That is not something this page can do.');
  });
  if (out && out !== who.uid) await change(env, 'book', BOOK, (b) => { b.out.push({ to: [out], kind: 'request', until: new Date(+now + 12 * HOUR).toISOString() }); }).catch(() => {}); // the approval stands even if this message cannot be sent
  return requestsView(data, book, who);
}

// ---- reminders on phones (Web Push) -------------------------------------------------------------------------------

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
/** The browser makers' own delivery services. The address comes from the visitor's browser, so nothing else is ever called. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const pushable = (env, endpoint) => { try { const u = new URL(endpoint); return (u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname)) || (env.PUSH_TEST_ORIGIN && u.origin === env.PUSH_TEST_ORIGIN); } catch { return false; } };

/** The key the push services know us by: made once, by us, and kept where only the bridge can read it. */
async function pushKeys(env) {
  const have = (await load(env, 'keys')).data;
  if (have?.jwk) return have;
  return (await change(env, 'keys', {}, async (k) => {
    if (k.jwk) return false;
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    k.jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    k.pub = b64(await crypto.subtle.exportKey('raw', pair.publicKey));
  })).data;
}

async function hkdf(salt, secret, info, bytes) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}
/** Encrypt a message for one browser (RFC 8291): the delivery service in between cannot read it. */
export async function seal(device, message) {
  const theirs = unb64(device.p256dh); const auth = unb64(device.auth);
  const pair = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) }, pair.privateKey, 256));
  const secret = await hkdf(auth, shared, join(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await hkdf(salt, secret, enc.encode('Content-Encoding: nonce\0'), 12) }, key, join(enc.encode(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

/** Send one message to one browser. Resolves to 'sent', 'gone' (it no longer wants them) or 'failed'. */
async function push(env, keys, device, message, passes) {
  const { origin } = new URL(device.endpoint);
  passes[origin] = passes[origin] || (async () => {
    const part = (o) => b64(enc.encode(JSON.stringify(o)));
    const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: origin, exp: Math.floor(Date.now() / 1000) + 6 * 3600, sub: String(env.SITE_ORIGINS || '').split(',')[0].trim() })}`;
    const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    return `${body}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(body)))}`;
  })();
  try {
    const res = await fetch(device.endpoint, { method: 'POST', redirect: 'manual', headers: { Authorization: `vapid t=${await passes[origin]}, k=${keys.pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' }, body: await seal(device, JSON.stringify(message)) });
    await res.body?.cancel?.().catch(() => {});
    return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed';
  } catch { return 'failed'; }
}

const at = (d, tz, long) => { const o = { hour: 'numeric', minute: '2-digit', ...(long ? { weekday: 'long' } : {}) }; try { return new Date(d).toLocaleString('en-US', { ...o, timeZone: tz || 'UTC' }); } catch { return `${new Date(d).toLocaleString('en-US', { ...o, timeZone: 'UTC' })} GMT`; } };
/** The days of a team where the phone is: Monday 00:00 GMT is still Sunday evening in New York. */
function teamDays({ slot, days, hours }, tz, now) {
  if (days === 'daily') return 'Every day';
  const ids = watches(slot, days); const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // By the soonest day, and the same for all of them, so that a change of the clocks within the week cannot split a team.
  const near = ids.map((id) => [id, nextStart(id, now)]).sort((a, b) => a[1] - b[1])[0]; const day = (zone) => names.indexOf(new Date(+near[1] + (hours?.[0] || 0) * HOUR).toLocaleDateString('en-US', { weekday: 'long', timeZone: zone }));
  let local; try { local = day(tz || 'UTC'); } catch { local = day('UTC'); }
  const name = (id) => names[(Number(id[0]) + local - Number(near[0]) + 7) % 7];
  return `${name(ids[0])} ${days === 'weekend' ? 'and' : 'to'} ${name(ids[ids.length - 1])}`;
}
/** A waiting message in plain words, with times in the time zone of the phone it is going to. */
function words(item, tz, now) {
  const page = '/members/#altar';
  const begins = item.slot && new Date(+nextStart(item.slot, now) + (item.hours?.[0] || 0) * HOUR); const long = item.hours ? ` (${item.hours[1] - item.hours[0]} ${item.hours[1] - item.hours[0] === 1 ? 'hour' : 'hours'})` : '';
  const when = item.slot && (item.days ? `${teamDays(item, tz, now)}, ${at(begins, tz)}${long}` : `${at(begins, tz, true)}${long}`);
  if (item.kind === 'watch') return { title: 'Your prayer watch is about to begin', body: `It starts at ${at(item.at, tz)}. Open the members' area to join the Prayer Room.`, url: '/members/', tag: 'watch' };
  if (item.kind === 'empty') return { title: 'The Prayer Room is empty', body: `Nobody has come in for the watch that began at ${at(item.at, tz)}.`, url: '/members/', tag: 'empty' };
  if (item.kind === 'moved') return { title: 'You have your new prayer watch', body: `A place came free: ${when}, every week.`, url: page, tag: 'moved' };
  if (item.kind === 'leader') return { title: 'You are leading a prayer watch', body: `${when}, every week. See who is in your group.`, url: page, tag: 'leader' };
  if (item.kind === 'placed') return { title: 'You are on a prayer watch', body: `${when}, every week. Thank you for serving.`, url: page, tag: 'placed' };
  if (item.kind === 'shifted') return { title: 'Your prayer time has changed', body: 'The prayer watches have new hours. Please look at your prayer time in the members\u2019 area.', url: page, tag: 'shifted' };
  if (item.kind === 'partner') return { title: 'A prayer partner has joined you', body: `${item.name} prays with you: ${when}, every week.`, url: page, tag: 'partner' };
  if (item.kind === 'removed') return { title: 'Your prayer watch has changed', body: `You are no longer in the watch on ${when}. Please choose another.`, url: page, tag: 'removed' };
  if (item.kind === 'request') return { title: 'Your prayer request is up', body: 'Members can now see it and pray with you.', url: '/members/#requests', tag: 'request' };
  return { title: item.title, body: item.text, url: '/members/', tag: 'notice' };
}

/** POST /device */
export async function device(env, who, body) {
  const what = String(body?.do || 'key');
  if (what === 'key') return { key: (await pushKeys(env)).pub };
  const endpoint = String(body.endpoint || '');
  if (what === 'off') { await change(env, 'devices', { all: {} }, (d) => { const n = Object.keys(d.all).length; for (const [id, x] of Object.entries(d.all)) if (x.uid === who.uid && x.endpoint === endpoint) delete d.all[id]; return Object.keys(d.all).length !== n; }); return { ok: true }; }
  if (what !== 'on') throw new Problem(400, 'unknown', 'That is not something this page can do.');
  if (endpoint.length > 1000 || !pushable(env, endpoint)) throw bad('This browser\'s reminder service is not one we can use.');
  let fits = false; try { fits = unb64(body.p256dh).length === 65 && unb64(body.auth).length === 16; } catch { /* not base64 */ }
  if (!fits) throw bad('This browser did not give us what we need to send reminders.');
  const made = { uid: who.uid, endpoint, p256dh: String(body.p256dh), auth: String(body.auth), tz: text(body.tz, 60), at: new Date().toISOString() };
  await change(env, 'devices', { all: {} }, (d) => {
    for (const [id, x] of Object.entries(d.all)) if (x.endpoint === endpoint) delete d.all[id]; // the same browser again, perhaps signed in as somebody else
    const mine = Object.entries(d.all).filter(([, x]) => x.uid === who.uid).sort((a, b) => a[1].at.localeCompare(b[1].at));
    for (const [id] of mine.slice(0, Math.max(0, mine.length - 5))) delete d.all[id];
    d.all[newId()] = made;
  });
  const sent = await push(env, await pushKeys(env), made, { title: 'Reminders are on', body: 'We will tell you here half an hour before your prayer watch.', url: '/members/#altar', tag: 'on' }, {});
  return { ok: true, sent: sent === 'sent' };
}

const BATCH = 30; // Cloudflare's free plan allows fifty outside requests for each run

/** Send what is waiting. A message leaves the queue before it is sent, so a fault can lose one but never repeat one. */
async function send(env, now) {
  const devices = (await load(env, 'devices')).data?.all || {};
  const ids = Object.keys(devices).sort();
  let batch = [];
  await change(env, 'book', BOOK, (b) => {
    batch = [];
    const left = [];
    for (const item of [...b.out].sort((x, y) => (y.kind === 'watch') - (x.kind === 'watch'))) { // a reminder is of no use once the watch has begun
      if (new Date(item.until) <= now) continue;
      const todo = ids.filter((id) => id > (item.after || '') && (item.to === 'all' || item.to.includes(devices[id].uid)));
      const some = todo.slice(0, BATCH - batch.length);
      batch.push(...some.map((id) => [id, item]));
      if (some.length < todo.length) left.push({ ...item, after: some.length ? some[some.length - 1] : item.after });
    }
    b.out = left;
  });
  if (!batch.length) return 0;
  const keys = await pushKeys(env); const passes = {};
  const results = await Promise.all(batch.map(([id, item]) => push(env, keys, devices[id], words(item, devices[id].tz, now), passes)));
  const gone = batch.filter((_, i) => results[i] === 'gone').map(([id]) => id);
  if (gone.length) await change(env, 'devices', { all: {} }, (d) => { for (const id of gone) delete d.all[id]; });
  return results.filter((r) => r === 'sent').length;
}

/** Every two minutes. */
export async function tick(env, now = new Date()) {
  const did = [];
  const first = (await load(env, 'book')).data;
  if (!first) return ['no altar yet'];
  let book = { ...BOOK, ...first };
  if (book.open || book.leadersOpen || Object.keys(book.marked).length) { // those on the register are expected, whoever else may see the timetable
    const len = book.length * HOUR; const start = begun(book, now);
    // Each person is told half an hour before their own hours begin, which may be while the watch is going on.
    const next = new Date(Math.floor(+now / HOUR) * HOUR + HOUR); const key = next.toISOString(); const of = begun(book, next); const into = Math.round((next - of) / HOUR);
    const id = slotAt(of); const due = (b) => Object.entries(b.people).filter(([, p]) => p.slots.includes(id) && hoursOf(p, id, b.length)[0] === into && p.away[id] !== of.toISOString()).map(([uid]) => uid);
    if (next - now <= 30 * 60e3 && book.reminded !== key && (!into || due(book).length)) {
      ({ data: book } = await change(env, 'book', BOOK, (b) => {
        if (b.reminded === key) return false;
        b.reminded = key;
        for (const p of Object.values(b.people)) for (const [s, when] of Object.entries(p.away)) if (new Date(when) < now - len) delete p.away[s];
        const to = due(b);
        const leader = into ? '' : b.slots[id]?.leader; if (leader && b.people[leader]?.away[id] !== key) to.push(leader);
        for (const p of Object.values(b.people)) for (const s of Object.keys(p.noted || {})) if (!p.away[s]) delete p.noted[s];
        tidy(b);
        if (to.length) b.out.push({ to, kind: 'watch', at: key, until: new Date(+next + 10 * 60e3).toISOString() });
        queueMail(env, b, to, key);
        did.push(`reminders for ${to.length}`);
      }));
    }
    if (now - start >= 10 * 60e3 && book.alerted !== start.toISOString() && (book.alert.length || book.slots[slotAt(start)]?.leader)) {
      const state = await getDoc(env, 'room/state');
      const key = start.toISOString();
      if (state?.count) ({ data: book } = await change(env, 'book', BOOK, (b) => { if (b.alerted === key) return false; b.alerted = key; })); // somebody came: it is not asked again when they have left
      else {
        ({ data: book } = await change(env, 'book', BOOK, (b) => {
          if (b.alerted === key) return false;
          b.alerted = key;
          const to = [...new Set([...b.alert, b.slots[slotAt(start)]?.leader].filter(Boolean))];
          b.out.push({ to, kind: 'empty', at: key, until: new Date(+now + HOUR).toISOString() });
          did.push('the room is empty: told the leaders');
        }));
      }
    }
  }
  { const noted = await noteExpected(env, book, BOOK, now); book = noted.book; did.push(...noted.did); }
  if (book.cleaned !== now.toISOString().slice(0, 10)) {
    const old = now - KEEP_DAYS * 24 * HOUR;
    const { result } = await change(env, 'requests', PRAYERS, (all) => { const n = all.list.length; all.list = all.list.filter((r) => new Date(r.answer?.at || r.shownAt || r.at) > old); return all.list.length !== n; });
    if (result) did.push('took down old prayer requests');
    ({ data: book } = await change(env, 'book', BOOK, (b) => { b.cleaned = now.toISOString().slice(0, 10); }));
    await clearRegister(env, now).catch(() => {}); // tomorrow is soon enough
    did.push(...await tidyCare(env, now).catch(() => []));
  }
  did.push(...await sendMail(env, book, BOOK, now).catch((e) => [`emails failed: ${e?.code || e?.message}`])); // never in the way of the phones
  if (book.out.length) did.push(`sent ${await send(env, now)} message(s)`);
  else did.push(...await keepRegister(env, book, BOOK, now)); // not in the same run: each may make only fifty outside requests
  return did;
}

/** Everything the altar holds about somebody who is deleting their account. */
export async function forgetAltar(env, uid) {
  await change(env, 'book', BOOK, (b) => {
    const before = JSON.stringify(b);
    delete b.people[uid]; delete b.marked[uid]; for (const c of b.closing) delete c.who[uid];
    for (const s of Object.values(b.slots)) { if (s.leader === uid) { delete s.leader; delete s.leaderName; } if (s.offers) s.offers = s.offers.filter((o) => o.uid !== uid); }
    b.alert = b.alert.filter((x) => x !== uid);
    for (const p of Object.values(b.people)) p.news = p.news.filter((n) => n.about !== uid); b.out = b.out.filter((o) => o.about !== uid); // their name, as it was told to the leader
    for (const m of b.mail || []) m.to = m.to.filter((x) => x !== uid);
    b.out = b.out.filter((o) => o.to === 'all' || (o.to = o.to.filter((x) => x !== uid)).length);
    for (const m of settle(b)) tell(b, m.uid, { kind: 'moved', from: m.from || undefined, slot: m.to, hours: m.hours });
    tidy(b);
    return JSON.stringify(b) !== before;
  });
  await forgetRegister(env, uid);
  await forgetAllowance(env, uid);
  await forgetClaim(env, uid);
  await forgetMail(env, uid);
  await change(env, 'devices', { all: {} }, (d) => { let any = false; for (const [id, x] of Object.entries(d.all)) if (x.uid === uid) { delete d.all[id]; any = true; } return any; });
  await change(env, 'requests', PRAYERS, (all) => {
    const before = JSON.stringify(all.list);
    all.list = all.list.filter((r) => r.uid !== uid);
    for (const r of all.list) { r.by = r.by.filter((x) => x !== mark(uid)); if (r.reports) r.reports = r.reports.filter((x) => x !== mark(uid)); }
    return JSON.stringify(all.list) !== before;
  });
}
