/**
 * Serving on a watch: somebody invited by a private link says which role they hold and which one watch they will keep,
 * and an administrator confirms it.
 *
 *   POST /claims   with the link's code: the roles and times to choose from, asking, taking it back.
 *                  Administrators: who is waiting, confirming, refusing, the roles, and the link itself.
 *
 * Each time has one leader and one partner. `leads` is the leader's place; `single` on any other role is the partner's
 * place, so two different roles marked `single` cannot share an hour. The leader takes the whole watch; everybody else may
 * take some of its hours (hours.js), with that share of the units that follow attendance.
 *
 * Nothing happens by asking: only an administrator's confirmation puts somebody on the watch, on the register and among
 * those with units. The titles of the roles and their units are typed on the page and kept in altar/claims, which only
 * the bridge can read; they do not belong in this code. People who ask see the titles, never the units.
 *
 * altar/claims: { code, roles: [{ id, title, pray, weekend, fixed, leads, single }], all: { uid: { name, country, role, slot, days, hours, at, state } } }
 */
import { Problem, getDoc, load, loadMany, change } from './store.js';
import { BLANK, history, hoursKept } from './allowances.js';
import { recheck } from './register.js';
import { partFrom, hoursOf, overlap } from './hours.js';

const EMPTY = { code: '', roles: [], all: {} };
const no = (message, code = 'not-possible') => new Problem(409, code, message);
const newId = () => crypto.randomUUID().replace(/-/g, '');
const plain = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/ +/g, ' ').trim().slice(0, max);
const units = (v) => { const n = Number(v || 0); if (!Number.isFinite(n) || n < 0 || n > 1000) throw no('Please give units as a number from 0 to 1000.'); return Math.round(n * 100) / 100; };
const DAYS = ['weekdays', 'weekend'];
const holds = (book, uid) => [...new Set([...(book.people[uid]?.slots || []), ...Object.entries(book.slots).filter(([, s]) => s.leader === uid).map(([id]) => id)])].sort();

/** A role for one person in the whole organization: does somebody else have it? Only confirming gives it, so a mistaken request never keeps the right person out. */
const heldBy = (book, claims, role, uid) => Boolean(role?.only) && Object.entries(claims.all).some(([other, c]) => other !== uid && (c.state === 'confirmed' ? c.role : c.kept) === role.id && holds(book, other).length > 0);

/** Why this role cannot be had at this time by this person, or '' when it can. `t` are the timetable's own tools. */
function hindrance(book, claims, t, role, { slot, days, hours }, uid) {
  if (!role) return 'That role is no longer on the list.';
  if (heldBy(book, claims, role, uid)) return 'That role belongs to one person, who already has it.';
  if (!DAYS.includes(days) || !t.isSlot(book, slot) || !t.watches(slot, days).includes(slot)) return 'The timetable has changed since. Please choose the time again.';
  const ids = t.watches(slot, days); let mine; try { mine = (!role.leads && partFrom(hours, book.length)) || [0, book.length]; } catch { return 'The timetable has changed since. Please choose the time again.'; }
  const meets = (theirs) => role.leads || overlap(mine, theirs);
  if (role.leads && ids.some((id) => book.slots[id]?.leader && book.slots[id].leader !== uid)) return 'Somebody else leads that time.';
  if (!role.leads && ids.some((id) => !book.people[uid]?.slots.includes(id) && Object.values(book.people).filter((p) => p.slots.includes(id)).length >= (book.slots[id]?.places || book.places))) return 'That time is full.';
  for (const [other, c] of Object.entries(claims.all)) {
    if (other === uid) continue;
    const clash = (id) => { const r = claims.roles.find((x) => x.id === id); return Boolean(r) && (role.leads ? Boolean(r.leads) : Boolean(role.single && r.single) && !r.leads); };
    // `kept`: the role somebody has until their new choice is confirmed.
    if (clash(c.state === 'confirmed' ? c.role : c.kept) && holds(book, other).some((id) => ids.includes(id) && meets(hoursOf(book.people[other], id, book.length)))) return 'Somebody already serves at that time.';
    if (c.state === 'waiting' && clash(c.role) && t.watches(c.slot, c.days).some((id) => ids.includes(id)) && meets(c.hours || [0, book.length])) return 'Somebody has already asked for that time.';
  }
  return '';
}

/** For somebody with the link, or who has asked before. */
function forMember(book, claims, t, uid, code) {
  const mine = claims.all[uid]; const invited = Boolean(claims.code) && code === claims.code;
  const own = !mine || mine.state === 'again' ? undefined : { title: claims.roles.find((r) => r.id === mine.role)?.title || '', slot: t.isSlot(book, mine.slot) ? mine.slot : undefined, days: mine.days, hours: mine.hours, state: mine.state };
  if (!invited) return { invited, mine: own, length: book.length };
  const hours = Array.from({ length: 24 / book.length }, (_, i) => String(i * book.length + book.first).padStart(2, '0'));
  const times = DAYS.flatMap((days) => hours.map((x) => ({ slot: `${days === 'weekend' ? 6 : 1}-${x}`, days })));
  // The hours of a watch a role can still have: [] when none, nothing said when all of them.
  const left = (r, x) => (!hindrance(book, claims, t, r, x, uid) ? null : r.leads || !r.single ? [] : Array.from({ length: book.length }, (_, n) => n).filter((n) => !hindrance(book, claims, t, r, { ...x, hours: [n, n + 1] }, uid)));
  return {
    invited, mine: own, length: book.length, roles: claims.roles.map((r) => ({ id: r.id, title: r.title, leads: r.leads, taken: heldBy(book, claims, r, uid) || undefined })),
    times: times.map((x) => { const some = claims.roles.map((r) => [r.id, left(r, x)]).filter(([, l]) => l); return { ...x, closed: some.filter(([, l]) => !l.length).map(([id]) => id), left: Object.fromEntries(some.filter(([, l]) => l.length)) }; }),
  };
}

/** The units that follow attendance: those of the role, or the part of them that goes with the hours taken. */
function worth(role, c, length) { const all = c.days === 'weekend' ? role.weekend : role.pray; return c.hours && !role.leads ? Math.round((all * (c.hours[1] - c.hours[0]) * 100) / length) / 100 : all; }

function forAdmin(book, claims, t) {
  const list = (state) => Object.entries(claims.all).filter(([, c]) => c.state === state).sort((a, b) => a[1].at.localeCompare(b[1].at)).map(([uid, c]) => {
    const role = claims.roles.find((r) => r.id === c.role); const had = holds(book, uid); const ids = t.isSlot(book, c.slot) ? t.watches(c.slot, c.days) : [];
    return { uid, name: c.name, country: c.country, at: c.at, title: role?.title || '', leads: role?.leads || undefined, slot: ids.length ? c.slot : undefined, days: c.days, hours: state === 'confirmed' ? book.people[uid]?.part?.[c.slot] : c.hours, ...(state === 'waiting' ? { problem: hindrance(book, claims, t, role, c, uid) || undefined, only: role?.only || undefined, rivals: (role?.only && Object.entries(claims.all).filter(([other, x]) => other !== uid && x.state === 'waiting' && x.role === role.id).length) || undefined, gives: had.filter((id) => !ids.includes(id)).map((id) => { const hours = book.people[uid]?.part?.[id]; return hours ? { id, hours } : id; }), pray: role && worth(role, c, book.length), fixed: role?.fixed } : {}) };
  });
  return { length: book.length, code: claims.code, roles: claims.roles, waiting: list('waiting'), confirmed: list('confirmed') };
}

/** `t`: the timetable's tools, { BOOK, isSlot, watches, place }. */
export async function claimsFor(env, who, body, t, now) {
  const what = String(body.do || 'see'); const { uid } = who;
  const docs = await loadMany(env, ['claims', 'book']);
  const book = { ...t.BOOK, ...(docs.book || {}) }; let claims = { ...EMPTY, ...(docs.claims || {}) };
  const save = async (fn) => { claims = (await change(env, 'claims', EMPTY, fn)).data; };

  if (['see', 'ask', 'withdraw'].includes(what)) {
    const code = String(body.code || '');
    if (what === 'ask') await save((c) => {
      if (!c.code || code !== c.code) throw no('This invitation is no longer open. Please ask for a new link.', 'link');
      if (c.all[uid]?.state === 'confirmed') throw no('You are already confirmed. To change it, please speak to an administrator.');
      if (body.agreed !== true) throw no('Please tick the box about the record of your prayer times first.');
      const role = c.roles.find((r) => r.id === body.role); if (!role) throw no('Please choose your role.');
      const hours = role.leads ? undefined : partFrom(body.hours, book.length);
      const wrong = hindrance(book, c, t, role, body, uid); if (wrong) throw no(`${wrong} Please choose another.`, 'full');
      if (!c.all[uid] && Object.keys(c.all).length >= 400) throw no('The list is full. Please speak to an administrator.');
      c.all[uid] = { name: plain(who.profile.name, 80), country: plain(who.profile.country, 60), role: role.id, slot: body.slot, days: body.days, ...(hours ? { hours } : {}), at: now.toISOString(), agreed: now.toISOString(), state: 'waiting', ...(c.all[uid]?.kept ? { kept: c.all[uid].kept } : {}) };
    });
    if (what === 'withdraw') await save((c) => {
      const x = c.all[uid]; if (!x || x.state === 'confirmed' || x.state === 'again') return false;
      if (x.kept) Object.assign(x, { state: 'again', role: x.kept }); else delete c.all[uid];
    });
    return forMember(book, claims, t, uid, code);
  }

  if (!who.admin) throw new Problem(403, 'admins', 'Only administrators can do that.');
  let latest = book;
  if (what === 'link') await save((c) => { c.code = body.on === true ? newId() : ''; });
  else if (what === 'role') await save((c) => {
    const id = c.roles.some((r) => r.id === body.id) ? body.id : null;
    if (body.on === false) { if (!id) return false; c.roles = c.roles.filter((r) => r.id !== id); return true; }
    const title = plain(body.title, 60); if (!title) throw no('Please give the role a name.');
    if (!id && c.roles.length >= 20) throw no('There can be twenty roles at most.');
    const role = { id: id || newId().slice(0, 12), title, pray: units(body.pray), weekend: units(body.weekend), fixed: units(body.fixed), leads: body.leads === true, single: body.leads === true || body.single === true, only: body.only === undefined ? Boolean(c.roles.find((r) => r.id === id)?.only) : body.only === true };
    c.roles = id ? c.roles.map((r) => (r.id === id ? role : r)) : [...c.roles, role];
    return true;
  });
  else if (what === 'refuse' || what === 'again') await save((c) => {
    const x = Object.hasOwn(c.all, String(body.uid)) && c.all[body.uid]; if (!x) return false;
    if (what === 'refuse') { if (x.state !== 'waiting') return false; x.state = 'refused'; } else { if (x.state !== 'confirmed') return false; x.state = 'again'; x.kept = x.role; }
    return true;
  });
  else if (what === 'confirm') {
    const c = Object.hasOwn(claims.all, String(body.uid)) ? claims.all[body.uid] : null;
    // What the administrator saw must still be what is asked, or they would confirm something else.
    if (!c || c.state !== 'waiting' || c.at !== body.at) throw no('That request has changed. Please look at the list again.');
    const profile = await getDoc(env, `members/${body.uid}`, who.token); // read as the administrator: the bridge itself may not
    if (!profile) throw no('That member has deleted their profile.');
    const role = claims.roles.find((r) => r.id === c.role);
    ({ data: latest } = await change(env, 'book', t.BOOK, (b) => {
      const wrong = hindrance(b, claims, t, role, c, body.uid); if (wrong) throw no(wrong);
      t.place(b, who, { uid: body.uid, profile, slot: c.slot, days: c.days, leads: role.leads, partner: role.single && !role.leads, hours: c.hours }, now);
      if (!b.marked[body.uid]) b.marked[body.uid] = now.toISOString();
      recheck(b, body.uid, now);
    }));
    // Each step can safely be done again: if one of these fails, pressing Confirm once more finishes the work.
    const pray = worth(role, c, book.length);
    await change(env, 'allowances', BLANK, (a) => {
      const old = a.people[body.uid]; const next = { pray, group: c.days, hours: hoursKept(latest, body.uid) };
      if (pray || role.fixed) a.people[body.uid] = { ...next, fixed: role.fixed, name: plain(profile.name, 80), since: old?.since || latest.marked[body.uid], was: history(old, next, hoursKept(book, body.uid), now) };
      else if (a.people[body.uid]) delete a.people[body.uid]; // a role without units: those of an earlier role do not stay
      else return false;
    });
    await save((x) => { if (x.all[body.uid]?.at !== c.at) return false; Object.assign(x.all[body.uid], { state: 'confirmed', by: uid, done: now.toISOString() }); delete x.all[body.uid].kept; });
  } else if (what !== 'list') throw new Problem(400, 'unknown', 'That is not something this page can do.');
  return forAdmin(latest, claims, t);
}

/** The prayer partners, to be named as such to whoever leads their watch. Somebody who may choose again is still one until the new choice is confirmed. */
export async function partnersIn(env) {
  const c = { ...EMPTY, ...((await load(env, 'claims')).data || {}) }; const partner = new Set(c.roles.filter((r) => r.single && !r.leads).map((r) => r.id));
  return new Set(Object.entries(c.all).filter(([, x]) => partner.has(x.state === 'confirmed' ? x.role : x.kept)).map(([uid]) => uid));
}
/** Somebody is deleting their account. */
export async function forgetClaim(env, uid) {
  if (!(await load(env, 'claims')).data?.all?.[uid]) return;
  await change(env, 'claims', EMPTY, (c) => (c.all[uid] ? delete c.all[uid] : false));
}
