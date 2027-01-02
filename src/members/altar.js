/* The prayer altar in the members' area: choosing, changing and leading watches, prayer requests, the daily guide,
   notices, reminders and each member's own record. Everything is decided by the bridge (bridge/altar.js); this page
   asks, and shows the answer. Page markup: scripts/lib/altar.js. */

import { startClaims, showClaims, refreshClaims, refreshList, serving, lengthOf } from './claims.js';

const $ = (id) => document.getElementById(id);
const HOUR = 3600e3;
let kit = null; // what members.js lends us: { ask, say, explain, user, admin, people, record }
let V = null; // the last answer from the bridge
let R = null; // the last list of prayer requests
let changing = null; // the time being changed for another: { slot, days, hours }
let mode = 'weekdays'; // what the timetable offers: a weekday team, a weekend team, or 'one' day at a time
let span = 0; // for how many hours: 0 is a whole watch
let day = ''; // the weekday shown in the timetable
let managing = ''; // the watch an administrator has opened: its id, after the name of the team if it is one
let busy = false;

/** Make an element: h('p', { class: 'x' }, 'text', child, …). Text is always set as text, never as HTML. */
function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (k === 'value') n.value = v; else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false && x !== ''));
  return n;
}
const link = (text, onclick, attrs = {}) => h('button', { type: 'button', class: 'members__link', onclick, ...attrs }, text);
const button = (text, onclick, ghost = false, attrs = {}) => h('button', { type: 'button', class: `btn${ghost ? ' btn--ghost' : ''} altar__btn`, onclick, ...attrs }, text);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

// ---- times: watches are fixed in universal time and shown in the visitor's own ------------------------------------
// `hours` is the part of a watch somebody takes, [from, to] in hours from its start; without it, the whole watch.

const lasts = () => V?.length || lengthOf();
const minute = (g) => { const d = startOf(soonest(watches(g.slot, g.days), g.hours), g.hours); return d.getHours() * 60 + d.getMinutes(); };
const sized = (hours) => (hours ? hours[1] - hours[0] : lasts());
const same = (a, b) => String(a || '') === String(b || '');
/** The start of this week's (or the running) turn of a watch, or of somebody's hours in it. */
function startOf(id, hours) {
  const now = Date.now(); const [from, to] = hours || [0, lasts()]; const d = new Date(now); d.setUTCHours(Number(id.slice(2)), 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((Number(id[0]) - d.getUTCDay() + 7) % 7) - 7); // last week's may still be going on, past midnight
  while (+d + to * HOUR <= now) d.setUTCDate(d.getUTCDate() + 7);
  return new Date(+d + from * HOUR);
}
const clock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const weekday = (d, style = 'long') => d.toLocaleDateString([], { weekday: style });
/** The hours, in the visitor's own time: for a team, those of its soonest day, because clocks may change within the week. */
const range = (id, days, hours) => { const a = startOf(soonest(watches(id, days), hours), hours); return `${clock(a)} – ${clock(new Date(+a + sized(hours) * HOUR))}`; };
const named = (id, hours) => `${weekday(startOf(id, hours))}, ${range(id, undefined, hours)}`;
const running = (id, hours) => +startOf(id, hours) <= Date.now();
function until(d) {
  const m = Math.round((d - Date.now()) / 60e3);
  if (m <= 0) return 'now';
  if (m < 60) return `in ${many(m, 'minute')}`;
  if (m < 48 * 60) return `in ${many(Math.round(m / 60), 'hour')}`;
  return `in ${Math.round(m / 1440)} days`;
}
const slot = (id) => V.slots.find((s) => s.id === id);

// ---- teams: the same hour on several days, as in bridge/altar.js -------------------------------------------------

const TEAMS = { weekdays: [1, 2, 3, 4, 5], weekend: [6, 0], daily: [1, 2, 3, 4, 5, 6, 0] };
const watches = (id, days) => (TEAMS[days] ? TEAMS[days].map((d) => `${d}-${id.slice(2)}`) : [id]);
const soonest = (ids, hours) => [...ids].sort((a, b) => startOf(a, hours) - startOf(b, hours))[0];
/** The days in the visitor's own time: a watch at 00:00 GMT on Monday is on Sunday evening in New York. */
function dayNames(id, days, style = 'long', hours = undefined) {
  if (days === 'daily') return 'Every day';
  const ids = watches(id, days); const near = soonest(ids, hours);
  const shift = startOf(near, hours).getDay() - Number(near[0]) + 7; // the same for all of them, so that a change of the clocks cannot split a team
  const name = (x) => weekday(new Date(2027, 0, 3 + ((Number(x[0]) + shift) % 7)), style); // 3 January 2027 is a Sunday
  return ids.length === 1 ? name(ids[0]) : `${name(ids[0])} ${days === 'weekend' ? 'and' : 'to'} ${name(ids[ids.length - 1])}`;
}
/** The same hours in GMT, which everybody can quote to each other: "5 – 8 AM GMT", with the days when they are not the visitor's own. Nothing for a visitor whose clock is on GMT. */
function gmt(id, days, hours) {
  const near = soonest(watches(id, days), hours); const a = startOf(near, hours); if (!a.getTimezoneOffset()) return '';
  const at = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).replace(/:00(?=\s?[AP]M)/i, '');
  const ids = watches(id, days); const shift = a.getUTCDay() - Number(near[0]) + 7; const name = (x) => weekday(new Date(2027, 0, 3 + ((Number(x[0]) + shift) % 7))); // the later hours of a watch may fall on the next day
  const on = days === 'daily' || a.getDay() === a.getUTCDay() ? '' : `${ids.length === 1 ? name(ids[0]) : `${name(ids[0])} ${days === 'weekend' ? 'and' : 'to'} ${name(ids[ids.length - 1])}`}, `;
  return `${on}${at(a)} – ${at(new Date(+a + sized(hours) * HOUR))} GMT`;
}
const inGmt = (id, days, hours) => { const t = gmt(id, days, hours); return t ? ` (${t})` : ''; };
const said = ({ slot: id, days, hours }) => `${dayNames(id, days, 'long', hours)}, ${range(id, days, hours)}${inGmt(id, days, hours)}`;
/** In the week the clocks change where the visitor lives: from when the watch starts at another hour. */
function clocksChange(ids, hours) {
  const at = (id) => startOf(id, hours); const next = [...ids].sort((a, b) => at(a) - at(b)); const other = next.find((id) => clock(at(id)) !== clock(at(next[0])));
  return other ? h('span', { class: 'altar__flag' }, `The clocks change where you are: from ${weekday(at(other))} this watch starts at ${clock(at(other))}.`) : null;
}
/** Put watches together again as teams, so that five days read as one line: [{ slot, days, hours, ids }], the soonest first. From their ids, or from { id, hours }. */
function grouped(list) {
  const out = []; const all = list.map((x) => (typeof x === 'string' ? { id: x } : x)); const kind = (x) => `${x.id.slice(2)}|${x.hours || ''}`;
  for (const k of new Set(all.map(kind))) {
    const these = all.filter((x) => kind(x) === k); const hour = k.slice(0, 2); const { hours } = these[0]; let left = these.map((x) => x.id);
    for (const days of ['daily', 'weekdays', 'weekend']) {
      const team = watches(`1-${hour}`, days);
      if (team.every((id) => left.includes(id))) { out.push({ slot: team[0], days, hours, ids: team }); left = left.filter((id) => !team.includes(id)); }
    }
    for (const id of left) out.push({ slot: id, days: undefined, hours, ids: [id] });
  }
  const first = (g) => startOf(soonest(g.ids, g.hours), g.hours); return out.sort((a, b) => first(a) - first(b));
}
const key = (g) => `${g.days || 'one'}:${g.slot}:${g.hours || ''}`;
const joined = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
/** Who leads these watches, in a few words. */
function ledBy(ids) {
  const names = [...new Set(ids.map((id) => slot(id)?.leader).filter(Boolean))];
  if (!names.length) return '';
  return `${joined(names)}${ids.every((id) => slot(id)?.leader) ? '' : ' on some days'}`;
}

// ---- asking the bridge --------------------------------------------------------------------------------------------

async function act(path, body, done = '') {
  if (busy) { kit.say('One moment, please. The last thing you pressed is still being saved.'); return false; }
  busy = true;
  document.body.classList.add('is-busy');
  let ok = false;
  try {
    const answer = await kit.ask(path, body);
    if (path === '/altar') V = answer; else R = answer;
    ok = true;
    kit.say(typeof done === 'function' ? done() : done);
  } catch (err) {
    kit.say(err.message, true);
    if (path === '/altar' && ['full', 'not-possible'].includes(err.code)) try { V = await kit.ask('/altar', { do: 'see' }); } catch { /* the page keeps what it had */ }
  }
  busy = false;
  clearTimeout(act.timer); act.timer = setTimeout(() => kit.say(''), 9000); // it stays in view while it is up, so it must not stay for ever
  document.body.classList.remove('is-busy');
  draw();
  return ok;
}
const altar = (body, done) => act('/altar', body, done);
const requests = (body, done) => act('/requests', body, done);

// ---- tabs ---------------------------------------------------------------------------------------------------------

const TABS = { home: 'tHome', altar: 'tAltar', requests: 'tRequests', guide: 'tGuide' };
const allowed = (tab) => tab === 'home' || kit.admin || (tab === 'altar' && Boolean(V?.slots)) || V?.[{ altar: 'open', requests: 'requestsOpen', guide: 'guideOpen' }[tab]];
function open(tab, scroll = true) {
  if (!V || !TABS[tab] || !allowed(tab) || $('members').classList.contains('is-invited')) tab = 'home'; // an invitation is answered on the first tab, with the rest put away
  for (const [k, id] of Object.entries(TABS)) $(id).hidden = k !== tab;
  for (const b of $('mTabs').children) { const on = b.dataset.tab === tab; b.classList.toggle('is-on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  history.replaceState(null, '', tab === 'home' ? location.pathname : `#${tab}`);
  if (scroll) $('mTabs').scrollIntoView({ block: 'start', behavior: 'smooth' });
  if (tab === 'requests') { requests({ do: 'see' }); if (kit.admin) desk(); }
  if (tab === 'guide') guide();
  if (tab === 'altar' && V.admin) { showClaims(); register(); allowances(); }
}
const shown = () => Object.keys(TABS).find((k) => !$(TABS[k]).hidden) || 'home';

/** For administrators: say who can see a part, and let them open or close it. */
function gate(id, part, isOpen, what) {
  const box = $(id);
  box.hidden = !kit.admin;
  if (!kit.admin) return;
  const flip = () => { if (confirm(isOpen ? `Hide ${what} from members? Nothing is deleted.` : `Open ${what} to every member now?`)) altar({ do: 'open', part, on: !isOpen }, isOpen ? 'Hidden. Only administrators see it now.' : 'Open. Every member can see it now.'); };
  box.replaceChildren(h('p', { class: 'members__small members__preview' }, isOpen ? 'Open to every member. ' : 'Only administrators see this until it is opened. ', link(isOpen ? 'Hide it from members' : 'Open to every member', flip)));
}

/** The timetable opens in two steps: to pastors, so that they can offer to lead, and then to every member. */
function gateAltar() {
  const box = $('aGate'); box.hidden = !kit.admin;
  if (!kit.admin) return;
  const flip = (part, on, ask, done) => () => { if (confirm(ask)) altar({ do: 'open', part, on }, done); };
  const toAll = link('Open to every member', flip('altar', true, 'Open the prayer altar to every member now?', 'Open. Every member can see it now.'));
  box.replaceChildren(h('p', { class: 'members__small members__preview' }, V.open ? ['Open to every member. ', link('Hide it from members', flip('altar', false, 'Hide the prayer altar from members? Nothing is deleted.', 'Hidden from members.'))]
    : V.leadersOpen ? ['Open to pastors and heads of ministry, who can offer to lead. Members do not see it yet. ', toAll, ' ', link('Hide it from pastors', flip('leaders', false, 'Hide the prayer altar from pastors? Nothing is deleted, and anyone you have named still sees their own times.', 'Hidden from pastors.'))]
      : ['Only administrators, and anyone you name to lead, see this. ', link('Open to pastors first', flip('leaders', true, 'Let pastors and heads of ministry see the times and offer to lead?', 'Open to pastors. They can offer to lead now.')), ' ', toAll]));
}

// ---- the watches --------------------------------------------------------------------------------------------------

function newsLine(n) {
  const when = V.slots.some((s) => s.id === n.slot) ? said({ slot: n.slot, days: n.days || (n.daily ? 'daily' : undefined), hours: n.hours }) : 'a watch';
  if (n.kind === 'shifted') return 'The prayer watches have new hours, so your prayer time has changed. Please look at it below.';
  if (n.kind === 'partner') return `${n.name} is now your prayer partner: ${when}. Your group is listed below.`;
  if (n.kind === 'moved') return n.from ? `Your watch has been changed. You are now on ${when}.` : `A place came free. You are now on ${when}.`;
  if (n.kind === 'leader') return `You have been asked to lead the prayer watch: ${when}. Your group is listed below.`;
  if (n.kind === 'placed') return `You are confirmed on the prayer watch: ${when}. Thank you for serving.`;
  return `You are no longer on the watch: ${when}. Please choose another below.`;
}

function calendar() {
  // Written in universal time, as the watch is kept, so it stays right wherever the phone goes.
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const events = [...V.mine, ...V.leads].map(({ id, hours }) => { const a = startOf(id, hours); return ['BEGIN:VEVENT', `UID:watch-${id}@gloriousanchor.com`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(a)}`, `DTEND:${stamp(new Date(+a + sized(hours) * HOUR))}`, 'RRULE:FREQ=WEEKLY', 'SUMMARY:Prayer watch (GAIN prayer altar)', `DESCRIPTION:Join from ${location.origin}/members/`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Your prayer watch is about to begin', 'TRIGGER:-PT30M', 'END:VALARM', 'END:VEVENT'].join('\r\n'); });
  const file = new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Glorious Anchor//Prayer altar//EN', ...events, 'END:VCALENDAR', ''].join('\r\n')], { type: 'text/calendar' });
  const a = h('a', { href: URL.createObjectURL(file), download: 'prayer-watch.ics' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}

function drawMine() {
  const box = $('aMine');
  const bits = [];
  if (V.news.length) bits.push(h('div', { class: 'altar__news', role: 'status' }, V.news.map((n) => h('p', {}, newsLine(n))), link('Thank you, I have seen this', () => altar({ do: 'seen' }))));
  const offered = grouped(V.slots.filter((s) => s.offered).map((s) => s.id));
  for (const g of offered) bits.push(h('p', { class: 'altar__flag' }, `You have offered to lead: ${said(g)}. An administrator will confirm it. `, link('Withdraw', () => altar({ do: 'offer', slot: g.slot, days: g.days, on: false }, 'Your offer is withdrawn.'))));
  if (!V.mine.length && !V.leads.length && !offered.length) bits.push(h('p', {}, V.joining ? 'You have not chosen a time yet. Choose one below that you can keep every week.' : 'You have no prayer time yet. Offer to lead one below.'));
  const may = V.joining && !V.settled; // until the altar is open, only an administrator changes who prays when
  const list = h('ul', { class: 'altar__mine' });
  for (const g of grouped(V.leads.map((l) => l.id))) {
    const next = soonest(g.ids); const away = g.ids.filter((id) => V.leads.find((l) => l.id === id).away); const missable = soonest(g.ids.filter((id) => !away.includes(id) && !running(id))); // not the one going on now
    list.append(h('li', {}, h('strong', {}, said(g)), h('span', { class: 'members__small' }, `You lead this · ${nextLine(next)}`), clocksChange(g.ids),
      ...away.map(missing),
      missable ? h('span', { class: 'members__tools' }, link(`I cannot make ${g.days ? weekday(startOf(missable)) : 'the next one'}`, () => altar({ do: 'away', slot: missable, on: true }, 'Thank you for telling us. The administrators can see it. Please ask somebody to lead in your place.'))) : null));
  }
  for (const g of grouped(V.mine)) {
    const hrs = g.hours;
    const mine = g.ids.map((id) => V.mine.find((m) => m.id === id));
    const wants = V.wants.filter((w) => w.from && g.ids.includes(w.from));
    const away = mine.filter((m) => m.away); const next = soonest(g.ids, hrs); const missable = soonest(mine.filter((m) => !m.away && !running(m.id, hrs)).map((m) => m.id), hrs); const leader = ledBy(g.ids);
    const now = changing && key(changing) === key(g);
    list.append(h('li', { class: now ? 'is-changing' : '' },
      h('strong', {}, said(g)),
      h('span', { class: 'members__small' }, `${nextLine(next, hrs)} · ${leader ? `led by ${leader}` : 'leader to be named'}`), clocksChange(g.ids, hrs),
      ...away.map((m) => missing(m.id, hrs)),
      ...wants.map((want) => h('span', { class: 'altar__flag' }, `Waiting to change to ${named(want.to, want.hours)}. You keep this watch until a place comes free. `, link('Stop waiting', () => altar({ do: 'unwait', slot: want.to }, 'You have stopped waiting. Your watch is unchanged.')))),
      h('span', { class: 'members__tools' },
        !may ? null : now ? link('Keep this time', () => { changing = null; draw(); }) : link('Change the day or hours', () => { changing = { slot: g.slot, days: g.days, hours: hrs }; span = hrs ? sized(hrs) : 0; mode = g.days === 'weekend' || g.days === 'weekdays' ? g.days : g.days ? 'weekdays' : 'one'; day = weekday(startOf(g.slot, hrs)); draw(); $('aBoard').scrollIntoView({ block: 'start', behavior: 'smooth' }); }),
        missable ? link(`I cannot make ${g.days ? weekday(startOf(missable, hrs)) : 'the next one'}`, () => altar({ do: 'away', slot: missable, on: true }, 'Thank you for telling us. Your leader can see it.')) : null,
        may && link('Give up', () => { if (confirm(`Give up your prayer time, ${said(g)}? Someone else may take the place.`)) { if (now) changing = null; altar({ do: 'leave', slot: g.slot, days: g.days }, 'You have given up that time.'); } }))));
  }
  if (list.children.length) bits.push(list);
  for (const w of V.wants.filter((x) => !x.from)) bits.push(h('p', { class: 'altar__flag' }, `Waiting for a place on ${named(w.to, w.hours)}. `, link('Stop waiting', () => altar({ do: 'unwait', slot: w.to }, 'You have stopped waiting.'))));
  if (V.settled) bits.push(h('p', { class: 'members__small' }, 'You serve on this one watch. To change it, please speak to an administrator.'));
  if (V.mine.length || V.leads.length) bits.push(h('p', { class: 'members__small' }, link('Add my times to my calendar', calendar)));
  box.replaceChildren(...bits);

  $('aLead').hidden = !V.leads.length;
  $('aLeads').replaceChildren(...grouped(V.leads.map((l) => l.id)).map((g) => {
    const people = new Map(); // one line for each person, whichever of the days they come
    for (const id of g.ids) for (const p of V.leads.find((l) => l.id === id).people) { const k = `${p.name}|${p.country}`; const x = people.get(k) || people.set(k, { ...p, on: [], misses: [], at: new Set() }).get(k); x.on.push(weekday(startOf(id), 'short')); if (p.hours) x.at.add(range(id, undefined, p.hours)); if (p.away) x.misses.push(weekday(startOf(id))); }
    return h('div', { class: 'altar__group' }, h('h3', {}, said(g)),
      people.size ? h('ul', { class: 'members__people' }, [...people.values()].map((p) => h('li', {}, h('strong', {}, p.name), h('span', { class: 'members__small' }, [p.partner ? 'Prayer partner' : '', p.country, [...p.at].join(', '), p.on.length < g.ids.length ? p.on.join(', ') : '', p.misses.length ? `will miss ${joined(p.misses)}` : ''].filter(Boolean).join(' · '))))) : h('p', { class: 'members__small' }, 'Nobody has chosen this time yet.'));
  }));
}
const missing = (id, hours) => h('span', { class: 'altar__flag' }, `You have told us you will miss ${weekday(startOf(id, hours))}. `, link('I can make it after all', () => altar({ do: 'away', slot: id, on: false }, 'Thank you. You are expected as usual.')));
const nextLine = (id, hours) => { const a = startOf(id, hours); return running(id, hours) ? 'On now' : `Next: ${weekday(a)} at ${clock(a)}, ${until(a)}`; };

/** The hours of a watch, from its start, at which somebody prays. */
const prayed = (s) => s.filled || (s.n || s.leader ? Array.from({ length: V.length }, (_, i) => i) : []);
/** Does somebody pray at all of these hours, or at any hour of the watch when none are given? */
const covered = (s, hours) => { const all = prayed(s); return hours ? Array.from({ length: hours[1] - hours[0] }, (_, i) => hours[0] + i).every((x) => all.includes(x)) : all.length > 0; };

/** The parts of a watch to choose from, for the number of hours wanted. */
const parts = () => (span && span < V.length ? Array.from({ length: V.length - span + 1 }, (_, i) => [i, i + span]) : [undefined]);

function drawBoard() {
  $('aBoard').hidden = V.settled || (!V.joining && !V.pastor); // somebody confirmed on a watch keeps that one, and sees no others
  $('aChanging').hidden = !changing;
  if (changing) $('aChanging').replaceChildren(`Choose your new time in place of ${said(changing)}. `, link('Keep the one I have', () => { changing = null; draw(); }));
  $('aBoardTitle').textContent = V.joining ? 'Choose your prayer time' : 'Offer to lead a prayer time';
  const led = V.slots.filter((s) => s.leader).length; const week = V.slots.length * V.length; const kept = V.slots.reduce((n, s) => n + prayed(s).length, 0);
  $('aCover').replaceChildren(h('strong', {}, `${kept} of ${week}`), ` hours this week have someone praying; ${led} of ${V.slots.length} watches ${led === 1 ? 'has' : 'have'} a leader.`);
  $('aBar').style.width = `${Math.round((100 * kept) / week)}%`;
  for (const b of $('aModes').children) { const on = b.dataset.mode === mode; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  const shorter = V.joining && V.length > 1; if (!shorter || span >= V.length) span = 0; // whoever can only offer to lead offers for the whole watch
  $('aSpanBox').hidden = !shorter; $('aWhich').textContent = `${shorter ? 3 : 2}. Which time?`;
  if (shorter) $('aSpans').replaceChildren(...Array.from({ length: V.length }, (_, i) => i + 1).map((n) => { const on = n === (span || V.length); return h('button', { type: 'button', class: on ? 'is-on' : '', 'aria-pressed': on ? 'true' : 'false', onclick: () => { span = n === V.length ? 0 : n; managing = ''; draw(); } }, h('strong', {}, many(n, 'hour')), h('small', {}, n === V.length ? 'The whole watch' : 'Part of a watch')); }));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  $('aZone').textContent = `Times and days are your own${zone ? ` (${zone.split('/').pop().replace(/_/g, ' ')})` : ''}. Watches are fixed in universal time (GMT), so yours may move by an hour when the clocks change where you live.`;
  $('aDays').hidden = $('aDayName').hidden = mode !== 'one';
  if (mode !== 'one') {
    const hours = [...new Set(V.slots.map((s) => s.id.slice(2)))];
    $('aSlots').replaceChildren(...hours.flatMap((x) => { const ids = watches(`1-${x}`, mode); return parts().map((part) => ({ slot: ids[0], days: mode, hours: part, ids })); }).sort((a, b) => minute(a) - minute(b)).map(row));
    return;
  }
  // Watches grouped by the visitor's own weekday, starting with today.
  const dayAhead = (i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return d; }; // from noon, so that a change of the clocks skips no day
  const days = Array.from({ length: 7 }, (_, i) => weekday(dayAhead(i)));
  if (!days.includes(day)) day = days[0];
  const byDay = Object.fromEntries(days.map((d) => [d, []]));
  for (const s of V.slots) for (const hours of parts()) byDay[weekday(startOf(s.id, hours))].push({ ...s, hours });
  $('aDays').replaceChildren(...days.map((d, i) => h('button', { type: 'button', class: `altar__day${d === day ? ' is-on' : ''}`, 'aria-pressed': d === day ? 'true' : 'false', onclick: () => { day = d; managing = ''; draw(); } }, h('span', {}, weekday(dayAhead(i), 'short')), h('small', {}, `${byDay[d].filter((s) => covered(s, s.hours)).length}/${byDay[d].length}`))));
  $('aDayName').textContent = day === days[0] ? `Today, ${day}` : day;
  $('aSlots').replaceChildren(...byDay[day].map((s) => ({ slot: s.id, days: undefined, hours: s.hours, ids: [s.id] })).sort((a, b) => minute(a) - minute(b)).map(row));
}

/** One line of the timetable: a single watch, or the same hour on all the days of a team. */
function row(g) {
  const all = g.ids.map(slot); const team = Boolean(g.days); const what = said(g); const { hours } = g;
  const have = g.ids.filter((id) => V.mine.some((m) => m.id === id)); const lead = g.ids.filter((id) => V.leads.some((l) => l.id === id));
  const other = have.some((id) => !same(V.mine.find((m) => m.id === id).hours, hours)); // theirs, but at other hours of it
  const weekend = (id) => id[0] === '0' || id[0] === '6'; // weekdays and weekend are kept by different people
  const others = [...V.mine, ...V.leads].map((m) => m.id).filter((id) => !(changing && watches(changing.slot, changing.days).includes(id)));
  const barred = others.some((id) => weekend(id) !== weekend(g.slot));
  const held = grouped(V.mine); // with no room for another, the one time they have is changed instead of refusing
  const instead = held.length === 1 && V.mine.length + g.ids.length - have.length > V.most ? held[0] : null;
  const waiting = !team && V.wants.some((w) => w.to === g.slot);
  const open = all.filter((s) => !have.includes(s.id) && !lead.includes(s.id)); // the days there is still something to take
  const full = open.some((s) => s.n >= s.places); const fullest = [...all].sort((a, b) => (a.places - a.n) - (b.places - b.n))[0];
  const unled = all.filter((s) => !s.leader); const offered = unled.length > 0 && unled.every((s) => s.offered);
  const offer = (primary) => (offered ? link('You have offered to lead. Withdraw', () => altar({ do: 'offer', slot: g.slot, days: g.days, on: false }, 'Your offer is withdrawn.'))
    : (primary ? (t, f) => button(t, f, false, { 'aria-label': `Offer to lead: ${what}` }) : link)(primary ? 'Offer to lead' : 'Offer to lead this time', () => altar({ do: 'offer', slot: g.slot, days: g.days, on: true }, 'Thank you. An administrator will confirm it.')));
  const actions = [];
  const done = () => `You are on the prayer watch: ${what}, every week. Thank you.`;
  if (lead.length && !open.length) actions.push(h('span', { class: 'altar__badge' }, 'You lead this'));
  else if (!open.length && other) actions.push(button('Change to these hours', async () => { if (await altar({ do: 'join', slot: g.slot, days: g.days, hours }, done)) { changing = null; draw(); } }, true, { 'aria-label': `Change to ${what}` }));
  else if (!open.length) actions.push(h('span', { class: 'altar__badge' }, 'Your time'));
  else if (waiting) actions.push(h('span', { class: 'altar__badge altar__badge--wait' }, 'Waiting'));
  else if (!V.joining) actions.push(unled.length && !offered ? offer(true) : h('span', { class: 'altar__badge altar__badge--wait' }, offered ? 'Offered' : 'Has a leader'));
  else if (barred) actions.push(h('span', { class: 'altar__badge altar__badge--wait' }, weekend(g.slot) ? 'You pray on weekdays' : 'You pray at the weekend'));
  else if (changing && !changing.days && !team) actions.push(button(full ? 'Ask to change' : 'Change to this', async () => { const from = changing.slot; if (await altar({ do: 'move', from, slot: g.slot, hours }, () => (V.mine.some((m) => m.id === g.slot) ? `Done. You are now on ${what}.` : `That watch is full, so you are on the waiting list. You keep your present watch until a place comes free.`))) { changing = null; draw(); } }, full, { 'aria-label': `${full ? 'Ask to change to' : 'Change to'} ${what}` }));
  else if (full && (team || changing)) actions.push(h('span', { class: 'altar__badge altar__badge--wait' }, 'Full'));
  else if (changing) actions.push(button('Change to this', async () => { const from = changing; if (await altar({ do: 'join', slot: g.slot, days: g.days, hours, from: from.slot, fromDays: from.days }, `Done. You are now on ${what}.`)) { changing = null; draw(); } }, false, { 'aria-label': `Change to ${what}` }));
  else if (full) actions.push(button('Wait for a place', () => altar({ do: 'wait', slot: g.slot, hours }, 'You are on the waiting list. We will move you in when a place comes free.'), true, { 'aria-label': `Wait for a place on ${what}` }));
  else if (instead) actions.push(button('Change to this', () => { if (confirm(`Change your prayer time from ${said(instead)} to ${what}?`)) altar({ do: 'join', slot: g.slot, days: g.days, hours, from: instead.slot, fromDays: instead.days }, `Done. You are now on ${what}.`); }, true, { 'aria-label': `Change to ${what}` }));
  else actions.push(button('Choose', () => altar({ do: 'join', slot: g.slot, days: g.days, hours }, done), false, { 'aria-label': `Choose ${what}` }));
  const extra = [];
  if (V.pastor && !hours && unled.length && (V.joining || offered)) extra.push(offer(false));
  const offers = new Set(all.flatMap((s) => (s.offers || []).map((o) => o.uid))).size; const mark = key(g);
  if (V.admin && !hours) extra.push(link(managing === mark ? 'Close' : `Manage${offers ? ` (${many(offers, 'offer')} to lead)` : ''}`, () => { managing = managing === mark ? '' : mark; draw(); }, { 'aria-expanded': managing === mark ? 'true' : 'false' }));
  const leader = ledBy(g.ids); const names = [...new Set(all.map((s) => s.name).filter(Boolean))]; const on = g.ids.some((id) => running(id, hours));
  return h('li', { class: `altar__slot${on ? ' is-now' : ''}${(have.length && !other) || lead.length ? ' is-mine' : ''}`, 'data-slot': g.slot, 'data-days': g.days || 'one' },
    h('div', { class: 'altar__what' },
      h('strong', {}, range(g.slot, g.days, hours), on ? h('em', {}, ' on now') : null),
      team ? h('span', {}, dayNames(g.slot, g.days, 'long', hours)) : null,
      gmt(g.slot, g.days, hours) ? h('span', { class: 'members__small' }, gmt(g.slot, g.days, hours)) : null,
      names.length ? h('span', {}, names.join(', ')) : null,
      h('span', { class: 'members__small' }, leader ? `Led by ${leader}` : 'Leader to be named'),
      hours && !all.some((s) => covered(s, hours)) ? h('span', { class: 'members__small' }, 'Nobody has this time yet') : null,
      hours && fullest.n < fullest.places ? null : h('span', { class: 'members__small' }, fullest.n >= fullest.places ? `Full${team && all.some((s) => s.n < s.places) ? ` on ${joined(all.filter((s) => s.n >= s.places).map((s) => weekday(startOf(s.id))))}` : ` (${fullest.places})`}${!team && fullest.waiting ? `, ${fullest.waiting} waiting` : ''}` : `${fullest.n} of ${fullest.places} places taken`),
      extra.length ? h('span', { class: 'members__tools' }, extra) : null),
    h('div', { class: 'altar__do' }, actions),
    V.admin && managing === mark ? manage(g) : null);
}

/** Every time there is, for administrators: weekdays and weekend side by side, who leads, who is the partner, and what is free. */
function drawGlance() {
  const list = V?.admin && V.slots ? serving() : null; $('aGlance').hidden = !V?.admin || !V.slots; if ($('aGlance').hidden) return;
  const served = new Map((list?.confirmed || []).filter((p) => !p.leads).map((p) => [p.uid, p])); const free = { weekdays: [0, 0], weekend: [0, 0] };
  const at = (d, timeZone) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone }).replace(/:00(?=\s?[AP]M)/i, '');
  const line = (kind, what, ...text) => h('p', { class: `is-${kind}` }, h('small', {}, what), ...text);
  const cell = (x, days) => {
    const ids = watches(`1-${x}`, days); const all = ids.map(slot); const out = []; const near = soonest(ids);
    const brief = (part) => { const a = startOf(near, part); return `${at(a)} – ${at(new Date(+a + sized(part) * HOUR))}`; };
    const asks = (list?.waiting || []).filter((p) => p.slot && watches(p.slot, p.days).some((id) => ids.includes(id))); const asked = (leads) => asks.filter((p) => Boolean(p.leads) === leads);
    const say = (leads) => asked(leads).map((p) => line('asked', leads ? 'Leader: waiting for you' : 'Partner: waiting for you', p.name, p.hours ? h('span', {}, brief(p.hours)) : null));
    const leaders = [...new Set(all.map((s) => s.leader).filter(Boolean))]; const unled = all.filter((s) => !s.leader);
    const people = new Map(); for (const s of all) for (const p of s.people || []) people.set(p.uid, { ...p, on: [...(people.get(p.uid)?.on || []), s.id] });
    const partners = [...people.values()].filter((p) => served.has(p.uid)); const others = people.size - partners.length;
    const has = (p, i) => !p.hours || (p.hours[0] <= i && i < p.hours[1]);
    const open = Array.from({ length: V.length }, (_, i) => i).filter((i) => !partners.some((p) => p.on.length === ids.length && has(p, i)) && !asked(false).some((p) => has(p, i)));
    const gaps = open.reduce((g, i) => { const last = g.at(-1); if (last && last[1] === i) last[1] = i + 1; else g.push([i, i + 1]); return g; }, []);
    if (unled.length && !asked(true).length) free[days][0] += 1;
    if (list && open.length) free[days][1] += 1;
    if (list && unled.length === all.length && open.length === V.length && !asks.length) out.push(line('free', 'Leader and partner', 'Free'));
    else {
      if (leaders.length) out.push(line('full', 'Leader', joined(leaders)));
      if (unled.length && !asked(true).length) out.push(line('free', 'Leader', leaders.length ? `Free: ${joined(unled.map((s) => dayNames(s.id)))}` : 'Free'));
      out.push(...say(true));
      for (const p of partners) { const role = list.roles.find((r) => r.title === served.get(p.uid).title); out.push(line('full', role?.only ? role.title : 'Partner', p.name, p.hours ? h('span', {}, brief(p.hours)) : null)); }
      out.push(...say(false));
      if (!list) out.push(line('none', 'Partner', 'Loading…')); else if (open.length) out.push(line('free', 'Partner', 'Free', open.length < V.length ? h('span', {}, gaps.map(brief).join(', ')) : null));
    }
    if (others && list) out.push(line('none', `and ${many(others, 'other member')}`));
    return h('td', {}, out);
  };
  const hours = [...new Set(V.slots.map((s) => s.id.slice(2)))].sort((a, b) => minute({ slot: `1-${a}`, days: 'weekdays' }) - minute({ slot: `1-${b}`, days: 'weekdays' }));
  const zones = [['UTC', 'GMT'], ['Africa/Lagos', 'WAT']]; const now = new Date(); const here = at(now);
  $('lRows').replaceChildren(...hours.map((x) => {
    const a = startOf(soonest(watches(`1-${x}`, 'weekdays'))); const b = new Date(+a + V.length * HOUR);
    return h('tr', {}, h('th', { scope: 'row' }, `${at(a)} – ${at(b)}`, ...zones.filter(([tz]) => at(now, tz) !== here).map(([tz, name]) => h('small', {}, `${at(a, tz)} – ${at(b, tz)} ${name}`))), cell(x, 'weekdays'), cell(x, 'weekend'));
  }));
  const say = ([l, p]) => (l || p ? `${many(l, 'watch', 'watches')} without a leader, ${p} with room for a partner` : 'every place is taken');
  $('lSum').replaceChildren(...(list ? [h('strong', {}, 'Monday to Friday: '), `${say(free.weekdays)}. `, h('br'), h('strong', {}, 'Saturday and Sunday: '), `${say(free.weekend)}.`] : []));
  const zone = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop().replace(/_/g, ' ');
  $('lZone').textContent = `The times in bold are your own${zone ? ` (${zone})` : ''}. The days are those of GMT, so a late watch may fall on the day before or after where you are. WAT is the time in Nigeria.`;
}

/** An administrator's tools for one watch, or for a team. */
function manage(g) {
  const all = g.ids.map(slot); const same = (f) => (new Set(all.map(f)).size === 1 ? f(all[0]) || '' : '');
  const pastor = (p) => ['Pastor', 'Head of ministry'].includes(p.role) || (p.teams || []).includes('pastors');
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  const people = kit.people(); const had = same((s) => s.leaderId); const mixed = !had && all.some((s) => s.leaderId);
  const options = (list) => list.sort(byName).map((p) => { const o = h('option', { value: p.uid }, `${p.name}${p.country ? ` (${p.country})` : ''}`); o.selected = p.uid === had; return o; });
  const pick = h('select', { id: 'aLeader' }, mixed ? h('option', { value: 'keep' }, 'Different leaders on different days') : null, h('option', { value: '' }, 'No leader yet'), h('optgroup', { label: 'Pastors and heads of ministry' }, options(people.filter(pastor))), h('optgroup', { label: 'Other members' }, options(people.filter((p) => !pastor(p)))));
  if (!had) pick.value = mixed ? 'keep' : '';
  const start = { leader: pick.value, name: same((s) => s.name), places: same((s) => s.own), days: g.days || 'one' };
  const scope = h('select', { id: 'aScope' }, [['one', 'This day only'], ['weekdays', 'Weekday team'], ['weekend', 'Weekend team'], ['daily', 'Every day']].filter(([v]) => v === start.days || v === 'daily' || !g.days).map(([v, t]) => {
    const inTeam = v === 'one' || v === 'daily' || watches(g.slot, v).includes(g.slot); if (!inTeam) return null;
    const o = h('option', { value: v }, v === 'daily' ? t : v === 'one' ? `${t} (${dayNames(g.slot)})` : `${t} (${dayNames(g.slot, v)})`); o.selected = v === start.days; return o;
  }));
  const name = h('input', { type: 'text', id: 'aName', maxlength: 60, value: start.name, placeholder: 'For example: Dawn watch' });
  const places = h('input', { type: 'number', id: 'aPlaces', min: 1, max: 100, value: start.places, placeholder: `${V.places} (the usual number)` });
  const offers = [...new Map(all.flatMap((s) => (s.offers || []).map((o) => [o.uid, { ...o, on: all.filter((x) => x.offers?.some((y) => y.uid === o.uid)).map((x) => x.id) }]))).values()];
  const crowd = new Map(); for (const s of all) for (const p of s.people) { const x = crowd.get(p.uid) || crowd.set(p.uid, { ...p, on: [], misses: [], at: new Set() }).get(p.uid); x.on.push(s.id); if (p.hours) x.at.add(range(s.id, undefined, p.hours)); if (p.away) x.misses.push(weekday(startOf(s.id))); }
  return h('div', { class: 'altar__manage' },
    offers.length ? h('div', {}, h('p', {}, h('strong', {}, 'Offers to lead')), h('ul', { class: 'members__people' }, offers.map((o) => h('li', {}, h('strong', {}, o.name), o.on.length < g.ids.length ? h('span', { class: 'members__small' }, o.on.map((id) => weekday(startOf(id), 'short')).join(', ')) : null, h('span', { class: 'members__tools' }, link('Accept', () => altar({ do: 'leader', slot: g.slot, days: g.days, uid: o.uid, offered: true }, `${o.name} now leads this time.`)), link('Decline', () => altar({ do: 'refuse', slot: g.slot, days: g.days, uid: o.uid }, 'Declined.'))))))) : null,
    h('label', { for: 'aScope' }, 'Which days'), scope,
    h('label', { for: 'aLeader' }, 'Leader'), pick,
    h('label', { for: 'aName' }, 'Name of this prayer group ', h('span', { class: 'members__opt' }, '(optional)')), name,
    h('label', { for: 'aPlaces' }, 'Places ', h('span', { class: 'members__opt' }, '(leave empty for the usual number)')), places,
    button('Save this time', async () => {
      const days = scope.value; const uid = pick.value; const wider = days !== start.days; const wanted = { slot: g.slot, days };
      // Only what was changed is sent, so that saving a team never wipes what differs from day to day.
      const details = name.value !== start.name || places.value !== String(start.places) || (wider && (name.value || places.value));
      const lead = uid !== 'keep' && (uid !== start.leader || (wider && uid));
      if (details && !(await altar({ do: 'slot', ...wanted, name: name.value, places: places.value }, 'Saved.'))) return;
      if (lead) await altar({ do: 'leader', ...wanted, uid }, 'Saved.'); else if (!details) kit.say('Nothing was changed.');
    }),
    h('p', { class: 'altar__sub' }, h('strong', {}, `Praying at this time: ${crowd.size}`)),
    crowd.size ? h('ul', { class: 'members__people' }, [...crowd.values()].map((p) => h('li', {}, h('strong', {}, p.name), h('span', { class: 'members__small' }, [p.country, [...p.at].join(', '), p.on.length < g.ids.length ? p.on.map((id) => weekday(startOf(id), 'short')).join(', ') : '', p.misses.length ? `will miss ${joined(p.misses)}` : ''].filter(Boolean).join(' · ')), h('span', { class: 'members__tools' }, link('Remove', () => { if (confirm(`Remove ${p.name} from ${said(g)}? They will be told.`)) altar({ do: 'drop', slot: g.slot, days: g.days, uid: p.uid }, 'Removed.'); }))))) : null);
}

// ---- notices and the next watch, on the first tab -----------------------------------------------------------------

function drawHome() {
  const list = V.notices || [];
  $('hNotices').replaceChildren(...list.map((n) => h('div', { class: 'members__card altar__notice' },
    h('h2', {}, n.title), ...n.text.split('\n').filter(Boolean).map((t) => h('p', {}, t)),
    h('p', { class: 'members__small' }, new Date(n.at).toLocaleDateString([], { day: 'numeric', month: 'long' }), V.admin ? ' · ' : null, V.admin ? link('Take this notice down', () => { if (confirm('Take this notice down?')) altar({ do: 'unnotice', id: n.id }, 'Taken down.'); }) : null))));
}

/** The host key, for the leader of the watch going on now or starting within ten minutes; gone from the page afterwards. */
function drawKey() {
  const box = $('mKey'); if (!box) return;
  const on = (V.leads || []).some((l) => startOf(l.id) - Date.now() <= 10 * 60e3);
  if (!on) { $('mKeyText').textContent = ''; $('mKeyBox').hidden = true; $('mKeyShow').hidden = false; $('mKeyNote').textContent = ''; }
  box.hidden = !on;
}
async function showKey() {
  const b = $('mKeyShow'); b.disabled = true; $('mKeyNote').textContent = '';
  try { $('mKeyText').textContent = (await kit.ask('/host-key', {})).key; $('mKeyBox').hidden = false; b.hidden = true; } catch (err) { $('mKeyNote').textContent = err.message; }
  b.disabled = false;
}

/** For administrators: whether a host key has been entered. The key itself is never sent back to this card. */
async function keyState(body = { do: 'state' }, done = '') {
  try {
    const k = await kit.ask('/host-key', body);
    $('kState').textContent = k.saved ? `Entered on ${new Date(k.at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}. Leaders on duty can use it.` : 'Not entered yet, so leaders cannot use it.';
    $('kRemove').hidden = !k.saved; if (done) { $('kForm').reset(); kit.say(done); }
  } catch (err) { if (done) kit.say(err.message, true); }
}

/** The member's own times, above the tabs, so that they are in view on every one of them. */
function drawTimes() {
  drawKey();
  const box = $('mTimes'); const ids = V.slots ? [...new Set([...V.mine.map((m) => m.id), ...V.leads.map((l) => l.id)])] : [];
  const away = new Set([...(V.mine || []), ...(V.leads || [])].filter((m) => m.away).map((m) => m.id));
  box.hidden = !V.slots || !(V.joining || V.pastor || ids.length);
  if (box.hidden) return;
  const go = (text, ghost) => button(text, () => { open('altar'); if (!ids.length) $('aBoard').scrollIntoView({ block: 'start', behavior: 'smooth' }); }, ghost);
  if (!ids.length) {
    const offered = V.slots.some((s) => s.offered);
    box.replaceChildren(h('div', {}, h('h2', {}, offered ? 'You have offered to lead' : V.joining ? 'Choose your prayer time' : 'Will you lead a prayer time?'),
      h('p', {}, offered ? grouped(V.slots.filter((s) => s.offered).map((s) => s.id)).map((g) => `${said(g)}.`).join(' ') + ' An administrator will confirm it.' : 'Prayer day and night. Take the weekdays, the weekend, or single days, at an hour you can keep.')), go(offered ? 'See my offer' : V.joining ? 'Choose my time' : 'Offer to lead', offered));
    return;
  }
  const of = new Map([...V.mine, ...V.leads].map((m) => [m.id, m.hours])); const at = (id) => startOf(id, of.get(id));
  const next = ids.filter((id) => !away.has(id)).sort((a, b) => at(a) - at(b))[0] || ''; const soon = next && at(next) - Date.now() < 30 * 60e3;
  const join = $('mJoin'); const room = join && !join.closest('[hidden]:not(#tHome)');
  box.replaceChildren(h('div', {}, h('h2', {}, 'Your prayer times'),
    h('ul', {}, grouped(ids.map((id) => ({ id, hours: of.get(id) }))).map((g) => h('li', {}, h('strong', {}, said(g)), g.ids.some((id) => V.leads.some((l) => l.id === id)) ? h('span', { class: 'altar__badge' }, 'You lead') : null))),
    h('p', {}, !next ? 'You have told us you will miss the next ones.' : running(next, of.get(next)) ? 'Your watch is on now.' : `Next: ${named(next, of.get(next))}, ${until(at(next))}.`)),
  soon && room ? button('Join the Prayer Room', () => { open('home'); join.click(); }) : go(V.settled ? 'See my watch' : 'See or change', true));
}

/** The hours at which the watches can start, in the administrator's own time: "12 AM, 3 AM, 6 AM ...". */
function drawStarts(length, chosen) {
  const box = $('aSettings').elements.first; const hour = (h) => { const d = new Date(); d.setUTCHours(h, 0, 0, 0); return d; };
  box.replaceChildren(...Array.from({ length }, (_, first) => {
    const starts = Array.from({ length: 24 / length }, (_x, i) => hour(first + i * length)).sort((a, b) => a.getHours() - b.getHours() || a.getMinutes() - b.getMinutes());
    return h('option', { value: String(first) }, length === 1 ? 'Every hour' : starts.map((d) => clock(d).replace(/:00/, '')).join(', '));
  }));
  box.value = String(chosen % length);
}

function drawAdmin() {
  $('aSetup').hidden = !V.admin; $('aRegister').hidden = $('aAllow').hidden = !V.admin; $('hNoticeForm').hidden = !V.admin;
  if (!V.admin) return;
  const f = $('aSettings');
  if (!f.contains(document.activeElement)) { f.elements.hours.value = String(V.length); f.elements.places.value = V.places; f.elements.most.value = V.most; drawStarts(V.length, V.first || 0); }
  const bare = V.slots.filter((s) => !s.leader).length;
  const offers = new Map(); // by person and time, so that an offer for five days is one line
  for (const s of V.slots) for (const o of s.offers || []) { const k = `${o.uid}|${s.id.slice(2)}`; (offers.get(k) || offers.set(k, { ...o, ids: [] }).get(k)).ids.push(s.id); }
  const asks = [...offers.values()].flatMap((o) => grouped(o.ids).map((g) => ({ ...g, name: o.name })));
  $('aTodo').replaceChildren(
    h('p', {}, bare ? `${many(bare, 'watch', 'watches')} still ${bare === 1 ? 'needs' : 'need'} a leader.` : 'Every watch has a leader.', asks.length ? ` ${many(asks.length, 'offer')} to lead ${asks.length === 1 ? 'is' : 'are'} waiting: ` : ''),
    ...asks.map((g) => h('p', { class: 'members__small' }, link(`${g.name}: ${said(g)}`, () => {
      const at = g.days === 'daily' ? { ...g, days: 'weekdays' } : g; mode = at.days || 'one'; span = 0; day = weekday(startOf(g.slot)); managing = key(at); draw();
      document.querySelector(`#aSlots [data-slot="${g.slot}"]`)?.scrollIntoView({ block: 'center' });
    }))));
  $('aAlert').checked = V.alertMe === true;
  if (A) drawAllowances(); // its warnings follow the timetable
}

// ---- prayer requests ----------------------------------------------------------------------------------------------

function drawRequests() {
  gate('rGate', 'requests', V.requestsOpen, 'prayer requests'); drawDesk();
  if (!R) return;
  const wait = R.admin ? R.list.filter((r) => r.state === 'waiting' || (r.answer && !r.answer.ok)) : [];
  $('rWaiting').hidden = !wait.length;
  $('rQueue').replaceChildren(...wait.map((r) => prayer(r, true)));
  const rest = R.list.filter((r) => !wait.includes(r));
  $('rList').replaceChildren(...rest.map((r) => prayer(r, false)));
  $('rNone').hidden = rest.length > 0;
}

function prayer(r, queue) {
  const tools = [];
  if (queue) {
    if (r.state === 'waiting') tools.push(link('Show it to members', () => requests({ do: 'approve', id: r.id }, 'Members can now see it.')));
    else tools.push(link('Show the testimony', () => requests({ do: 'approve-answer', id: r.id }, 'Members can now read it.')));
    tools.push(link('Remove', () => { if (confirm('Remove this request? It cannot be brought back.')) requests({ do: 'remove', id: r.id }, 'Removed.'); }));
  } else if (r.mine) {
    if (!r.answer) tools.push(link('God has answered this', () => { const t = prompt('Praise God. Would you like to tell us what happened? (Leave empty if you prefer not to.)'); if (t !== null) requests({ do: 'answered', id: r.id, text: t }, 'Thank you for telling us.'); }));
    tools.push(link('Remove', () => { if (confirm('Remove your request?')) requests({ do: 'remove', id: r.id }, 'Removed.'); }));
  } else {
    tools.push(link('Report', () => { if (confirm('Report this request? It will be taken off the page until an administrator has looked at it.')) requests({ do: 'report', id: r.id }, 'Thank you. An administrator will look at it.'); }));
    if (R.admin) tools.push(link('Remove', () => { if (confirm('Remove this request?')) requests({ do: 'remove', id: r.id }, 'Removed.'); }));
  }
  const who = r.mine ? 'You' : r.name ? `${r.name}${r.anon ? ' (asked not to be named to members)' : ''}` : 'A member';
  return h('li', { class: `altar__prayer${r.answer ? ' is-answered' : ''}`, 'data-request': r.id },
    h('p', { class: 'members__small' }, [who, new Date(r.at).toLocaleDateString([], { day: 'numeric', month: 'short' }), r.who === 'leaders' ? 'leaders only' : '', r.reported ? 'reported by a member' : '', r.mine && r.state === 'waiting' ? 'waiting for an administrator to read it' : ''].filter(Boolean).join(' · ')),
    ...r.text.split('\n').filter(Boolean).map((t) => h('p', {}, t)),
    r.answer ? h('p', { class: 'altar__answer' }, h('strong', {}, 'Answered. '), r.answer.text || 'Thanks be to God.', r.mine && !r.answer.ok ? ' (Your words appear once an administrator has read them.)' : '') : null,
    h('div', { class: 'altar__pray' },
      queue || r.mine || r.answer ? null : button(r.did ? 'You prayed' : 'I prayed', () => requests({ do: 'pray', id: r.id }, 'Thank you for praying.'), r.did, { disabled: r.did }),
      r.prayed ? h('span', { class: 'members__small' }, `${many(r.prayed, 'person', 'people')} prayed`) : null),
    h('span', { class: 'members__tools' }, tools));
}

/** What visitors have sent from the public pages. Administrators only. */
let Q = null;
async function desk(body = { do: 'see' }, done = '') {
  const who = kit;
  try { const a = await kit.ask('/care-desk', body); if (kit !== who) return; Q = a.list; if (done) kit.say(done); $('vState').textContent = ''; } catch (err) { if (kit !== who) return; if (body.do === 'see') $('vState').textContent = err.message; else kit.say(err.message, true); }
  drawDesk();
}
const waUrl = (v) => { const n = v.replace(/[ ()-]/g, ''); return /^\+\d{8,15}$/.test(n) ? `https://wa.me/${n.slice(1)}` : ''; };
function drawDesk() {
  $('vCard').hidden = !kit.admin; if (!Q) return;
  const order = { waiting: 0, shown: 1, done: 2 }; const list = [...Q].sort((a, b) => order[a.state] - order[b.state] || b.at.localeCompare(a.at));
  if (!list.length) $('vState').textContent = 'Nobody has written yet.';
  $('vList').replaceChildren(...list.map((x) => {
    const story = x.kind === 'testimony'; const mail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.contact); const wa = waUrl(x.contact);
    const act = (what, done) => () => desk({ do: what, id: x.id }, done);
    return h('li', { class: `altar__prayer${x.state === 'waiting' ? '' : ' is-answered'}` },
      h('p', {}, h('strong', {}, { prayer: 'Asks for prayer', decision: 'Gave their life to Jesus', testimony: 'Testimony' }[x.kind])),
      h('p', { class: 'members__small' }, [x.name, x.country, new Date(x.at).toLocaleDateString([], { day: 'numeric', month: 'short' }), { waiting: 'waiting for you', shown: 'on the public page', done: 'dealt with' }[x.state], x.anon ? 'asked not to be named' : ''].filter(Boolean).join(' · ')),
      ...x.text.split('\n').filter(Boolean).map((t) => h('p', {}, t)),
      x.contact ? h('p', { class: 'care__contact' }, mail ? h('a', { href: `mailto:${encodeURIComponent(x.contact).replace('%40', '@')}` }, x.contact) : wa ? h('a', { href: wa, target: '_blank', rel: 'noopener' }, `${x.contact} (WhatsApp)`) : x.contact) : null,
      h('span', { class: 'members__tools' },
        story && x.state === 'waiting' ? link('Show it on the public page', () => { if (confirm('Show this testimony to everybody?')) act('approve', 'It is on the testimonies page within a minute or two.')(); }) : null,
        story && x.state === 'shown' ? link('Take it off the page', act('hide', 'It is off the page within a minute or two.')) : null,
        !story && x.state === 'waiting' ? link('We have prayed and replied', act('done', 'Marked as dealt with.')) : null,
        link('Remove', () => { if (confirm('Remove this message? It cannot be brought back.')) act('remove', 'Removed.')(); })));
  }));
}

// ---- today's guide ------------------------------------------------------------------------------------------------

let guides = null; let guideDay = new Date().getDate();
async function guide() {
  gate('gGate', 'guide', V.guideOpen, 'the daily prayer guide');
  try { guides = guides || await (await fetch('guide.json')).json(); } catch { $('gBody').replaceChildren(h('p', {}, 'Today\'s guide did not load. Please check your connection and try again.')); return; }
  const g = guides[guideDay - 1]; const today = guideDay === new Date().getDate();
  $('gBody').replaceChildren(
    h('p', { class: 'members__small' }, today ? `Today, ${new Date().toLocaleDateString([], { day: 'numeric', month: 'long' })}` : `Day ${guideDay} of the month`),
    h('h2', {}, g.title), h('blockquote', { class: 'altar__verse' }, h('p', {}, g.text), h('cite', {}, `${g.ref} (KJV)`)),
    h('p', {}, h('strong', {}, 'Pray')), h('ol', { class: 'altar__points' }, g.points.map((p) => h('li', {}, p))),
    h('span', { class: 'members__tools' }, guideDay > 1 ? link('Previous day', () => { guideDay--; guide(); }) : null, today ? null : link('Today', () => { guideDay = new Date().getDate(); guide(); }), guideDay < 31 ? link('Next day', () => { guideDay++; guide(); }) : null));
}

// ---- reminders on this phone --------------------------------------------------------------------------------------

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const MINE = 'ga-reminders'; // which account this browser's reminders were switched on for
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const worker = async () => { await navigator.serviceWorker.register('../sw.js'); return navigator.serviceWorker.ready; };

const LATER = 'ga-reminders-no'; // who said "No, thank you" to the box at the top, on this device
const isApple = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const hasTime = () => Boolean(V?.mine?.length || V?.leads?.length);
let M = null; // reminders by email: { ready, on, email }, once asked
let phoneOn = null; // null: not looked yet
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };
const turn = (words, on, press, label) => button(words, press, on, { 'aria-label': label });
const line = (title, words, ...tools) => h('div', { class: 'altar__switch' }, h('div', {}, h('p', {}, h('strong', {}, title)), h('p', { class: 'members__small' }, words)), ...tools);

/** Two switches, phone and email, and for as long as the phone has neither been switched on nor declined, a box at the top of every tab. */
async function drawReminders(note = '', wrong = false) {
  let now = false;
  if (canPush()) try { now = Notification.permission === 'granted' && localStorage.getItem(MINE) === kit.user.uid && Boolean(await (await navigator.serviceWorker.getRegistration('../'))?.pushManager.getSubscription()); } catch { /* treated as off */ }
  phoneOn = now;
  $('aRemind').replaceChildren(h('h3', {}, 'Reminders'),
    canPush() ? line('On this phone or computer', phoneOn ? 'On: half an hour before your prayer time, and when a place comes free.' : 'Off. Turn it on to be told half an hour before your prayer time.', turn(phoneOn ? 'Turn off' : 'Turn on', phoneOn, phoneOn ? off : switchOn, `${phoneOn ? 'Turn off' : 'Turn on'} reminders on this device`))
      : line('On this phone or computer', isApple() ? 'On an iPhone or iPad, press Share, then Add to Home Screen, and open Glorious Anchor from there. Then you can turn it on here. Or add your times to your calendar.' : 'This browser cannot show reminders. You can add your times to your calendar instead.'),
    ...(M?.ready && hasTime() ? [line('By email', !M.email ? 'Your profile has no email address we can use.' : M.on ? `On: half an hour before your prayer time, to ${M.email}.` : 'Off.', M.email ? turn(M.on ? 'Turn off' : 'Turn on', M.on, () => setMail(!M.on), `${M.on ? 'Turn off' : 'Turn on'} reminders by email`) : null)] : []),
    ...(M?.ready && kit.admin && M.email ? [h('p', { class: 'members__small' }, link('Send me a test email now', testMail))] : []),
    ...(M && !M.ready && kit.admin ? [h('p', { class: 'members__small members__preview' }, 'Reminders by email are built, but the sending service is not connected yet. Only administrators see this line.')] : []),
    ...(note ? [h('p', { class: 'members__small', role: 'status' }, note)] : []));
  drawNudge(note, wrong);
}
let nudged = false; // the box was used: it stays long enough to say what happened
function drawNudge(note = '', wrong = false) {
  const box = $('mNudge'); let declined = false; try { declined = localStorage.getItem(LATER) === kit.user.uid; } catch { /* private browsing */ }
  const say = nudged && note; if (phoneOn || !wrong) nudged = false;
  box.hidden = phoneOn === null || !hasTime() || (!say && (phoneOn || declined));
  if (box.hidden) return;
  if (phoneOn) { box.replaceChildren(h('div', {}, h('h2', {}, 'Your reminder is on'), h('p', { role: 'status' }, note))); return; }
  const no = link('No, thank you', () => { try { localStorage.setItem(LATER, kit.user.uid); } catch { /* private browsing */ } nudged = false; box.hidden = true; });
  const push = canPush();
  box.replaceChildren(h('div', {}, h('h2', {}, 'Be reminded before your prayer time'),
    h('p', {}, push ? 'Press the button, then press Allow. We will tell you on this device half an hour before.' : 'Press the button, then add it to your calendar. Your calendar will remind you half an hour before, every week.'), say ? h('p', { role: 'status' }, note) : null),
  h('div', { class: 'members__tools' }, push ? button('Remind me', () => { nudged = true; switchOn(); }) : button('Add to my calendar', () => { calendar(); try { localStorage.setItem(LATER, kit.user.uid); } catch { /* private browsing */ } box.replaceChildren(h('p', { role: 'status' }, 'Open the file that was saved, then press Add. Your calendar will remind you.')); }), no));
}
/** Asked once the member has a time, and again when they first choose one. */
let mailAsked = '';
async function loadMail() {
  const who = kit; if (mailAsked === who.user.uid || !(hasTime() || who.admin)) return; mailAsked = who.user.uid;
  try { const m = await who.ask('/mail', { do: 'see', tz: zone() }); if (kit === who) { M = m; drawReminders(); } } catch { mailAsked = ''; }
}
async function setMail(on) {
  try { M = await kit.ask('/mail', { do: 'set', on, tz: zone() }); drawReminders(M.on ? 'Reminders by email are on.' : 'Reminders by email are off.'); } catch (err) { drawReminders(err.message); }
}
async function testMail() {
  try { const r = await kit.ask('/mail', { do: 'test', tz: zone() }); drawReminders(r.sent ? `Sent to ${r.email}. Look in your inbox, and in spam if it is not there.` : `It was not sent (${r.why || 'no reason given'}).`); } catch (err) { drawReminders(err.message); }
}
async function switchOn() {
  for (const b of [...$('aRemind').querySelectorAll('.btn'), ...$('mNudge').querySelectorAll('.btn')]) b.disabled = true;
  try {
    if (await Notification.requestPermission() !== 'granted') { drawReminders('Notifications are blocked for this site. Allow them in your phone or browser settings, then try again.', true); return; }
    const { key } = await kit.ask('/device', { do: 'key' });
    const { pushManager } = await worker();
    const old = await pushManager.getSubscription();
    if (old && text64(old.options.applicationServerKey || new ArrayBuffer(0)) !== key) await old.unsubscribe();
    const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    const answer = await kit.ask('/device', { do: 'on', endpoint: sub.endpoint, p256dh: text64(sub.getKey('p256dh')), auth: text64(sub.getKey('auth')), tz: zone() });
    localStorage.setItem(MINE, kit.user.uid); localStorage.removeItem(LATER);
    drawReminders(answer.sent ? 'We have sent you one now, so you can see that it works.' : 'Saved, but the first message did not go through. If none arrives before your prayer time, turn reminders off and on again.');
  } catch (err) { drawReminders(err.code ? err.message : 'Reminders could not be turned on. Please try again, or use your calendar.', true); }
}
async function off() {
  try {
    const sub = await (await navigator.serviceWorker.getRegistration('../'))?.pushManager.getSubscription();
    if (sub) { await kit.ask('/device', { do: 'off', endpoint: sub.endpoint }); await sub.unsubscribe(); }
    localStorage.removeItem(MINE); localStorage.setItem(LATER, kit.user.uid); // they have decided: no box
    drawReminders('Reminders are off for this device.');
  } catch (err) { drawReminders(err.message); }
}

// ---- my record ----------------------------------------------------------------------------------------------------

async function drawRecord() {
  const visits = await kit.record(); // the last thirty days: [{ joinAt, leaveAt, seconds, open }]
  const box = $('aRecord');
  box.hidden = !visits.length;
  if (!visits.length) return;
  const now = Date.now(); const end = (v) => (v.open ? now : +new Date(v.leaveAt || v.joinAt));
  const total = visits.reduce((n, v) => n + (v.open ? (now - new Date(v.joinAt)) / 1000 : Number(v.seconds || 0)), 0);
  const days = new Set(visits.map((v) => new Date(v.joinAt).toDateString())).size;
  let kept = 0; // turns of the watches held now for which they were in the room at least ten minutes
  for (const { id, hours: part } of [...V.mine, ...V.leads]) for (let a = +startOf(id, part) - (running(id, part) ? 0 : 7 * 24 * HOUR); a > now - 30 * 24 * HOUR; a -= 7 * 24 * HOUR) {
    const b = a + sized(part) * HOUR;
    if (visits.reduce((n, v) => n + Math.max(0, Math.min(b, end(v)) - Math.max(a, +new Date(v.joinAt))), 0) >= 10 * 60e3) kept++;
  }
  const hours = Math.floor(total / 3600); const minutes = Math.round((total % 3600) / 60);
  $('aRecordText').textContent = `In the last thirty days you prayed with us on ${many(days, 'day')}, for ${hours ? `${many(hours, 'hour')} ` : ''}${many(minutes, 'minute')} in all${kept ? `, and kept ${many(kept, 'watch', 'watches')}` : ''}.`;
}

// ---- the register: for administrators, about the people they have put on it ---------------------------------------

let G = null; let month = new Date().toISOString().slice(0, 7); let opened = '';
const SAY = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused', skip: 'Not counted' };
const spell = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`);
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString([], { month: 'long', year: 'numeric' });
const tally = (p) => { const n = { present: 0, late: 0, absent: 0, excused: 0, skip: 0, mins: 0 }; for (const t of p.turns) { n[t.state]++; if (t.state !== 'skip') n.mins += t.mins; } return { ...n, all: p.turns.length - n.skip }; };

async function register(body = {}, done = '') {
  try { G = await kit.ask('/register', { do: 'see', month, ...body }); drawRegister(); if (done) { kit.say(done); allowances(); } return true; } catch (err) {
    if (!G) $('gRows').replaceChildren(h('li', {}, `The register did not load: ${err.message}`)); else { kit.say(err.message, true); drawRegister(); }
    return false;
  }
}
/** One watch in words: when it was and what the Prayer Room recorded. */
function facts(t) {
  const start = new Date(+new Date(t.at) + (t.from || 0) * HOUR); const when = `${start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  const end = t.len * 60;
  return [when, [t.lead ? 'leading' : '', t.mins ? `in the room for ${spell(t.mins)}` : 'not in the room', t.mins && t.in ? `came ${spell(t.in)} after the start` : '', t.mins && end - t.out > 0 ? `left ${spell(end - t.out)} before the end` : '', t.told !== undefined ? `told us ${t.told >= 60 ? `${Math.floor(t.told / 60)} hours` : `${t.told} minutes`} before` : '', t.unsure ? 'the time they left was not recorded' : '', t.fixed ? 'set by an administrator' : ''].filter(Boolean).join(' · ')];
}
function drawRegister() {
  const months = Array.from({ length: 13 }, (_, i) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7); });
  $('gMonth').replaceChildren(...months.map((m) => { const o = h('option', { value: m }, monthName(m)); o.selected = m === month; return o; }));
  const on = new Set(G.marked);
  $('gNone').hidden = G.people.length > 0; $('gCsv').hidden = !G.people.length;
  $('gNone').textContent = on.size ? `Nothing is recorded for ${monthName(month)} yet. Each prayer time is written up about a quarter of an hour after it ends.` : 'Nobody is on the register yet. Choose who is on it below.';
  $('gRows').replaceChildren(...G.people.map((p) => {
    const n = tally(p); const isOpen = opened === p.uid;
    return h('li', {},
      h('strong', {}, p.name), h('span', { class: 'members__small' }, [p.country, on.has(p.uid) ? '' : 'no longer on the register'].filter(Boolean).join(' · ')),
      h('span', { class: 'altar__tally' }, ['present', 'late', 'absent', 'excused'].map((k) => h('span', { class: `is-${k}${n[k] ? '' : ' is-none'}` }, `${n[k]} ${SAY[k].toLowerCase()}`))),
      h('span', { class: 'members__small' }, `${many(n.all, 'prayer time')} expected · ${spell(n.mins)} in the room`),
      h('span', { class: 'members__tools' }, link(isOpen ? 'Close' : 'See each time', () => { opened = isOpen ? '' : p.uid; drawRegister(); }, { 'aria-expanded': isOpen ? 'true' : 'false', 'aria-label': `${isOpen ? 'Close' : 'See each time'}: ${p.name}` })),
      isOpen ? h('ul', { class: 'altar__times-list' }, [...p.turns].reverse().map((t) => {
        const [when, what] = facts(t);
        const pick = h('select', { 'aria-label': `${p.name}, ${when}` }, [['', t.fixed || t.state === 'skip' ? 'Go back to what was recorded' : `${SAY[t.state]} (as recorded)`], ['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['excused', 'Excused'], ['skip', 'Do not count this time, for anyone']].map(([v, text]) => { const o = h('option', { value: v }, text); o.selected = v === (t.state === 'skip' ? 'skip' : t.fixed ? t.state : ''); return o; }));
        pick.addEventListener('change', () => { if (pick.value === 'skip' && !confirm(`Leave out ${when} for everybody? Use this when the Prayer Room was not working.`)) { drawRegister(); return; } register({ do: 'fix', at: t.at, uid: p.uid, as: pick.value }, 'The register is corrected.'); });
        return h('li', { class: `is-${t.state}` }, h('strong', {}, `${when}: ${SAY[t.state]}`), h('span', { class: 'members__small' }, what), pick);
      })) : null);
  }));
  const people = [...kit.people()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  $('gWho').textContent = `Who is on the register (${on.size})`;
  $('gPeople').replaceChildren(...people.map((p) => {
    const box = h('input', { type: 'checkbox' }); box.checked = on.has(p.uid);
    box.addEventListener('change', async () => { box.disabled = true; await register({ do: 'mark', uid: p.uid, on: box.checked }, box.checked ? `${p.name} is on the register, starting with their next prayer time.` : `${p.name} is off the register. What is already recorded stays.`); });
    return h('label', { class: 'members__check' }, box, h('span', {}, `${p.name}${p.country ? ` (${p.country})` : ''}`));
  }));
  const f = $('gRules'); if (!f.contains(document.activeElement)) for (const k of ['late', 'stay', 'notice']) f.elements[k].value = G.rules[k];
}
/** Hand over lines as a file for a spreadsheet. */
function sheet(name, lines, when = month) {
  const cell = (v) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; }; // a name that looks like a formula stays a name
  const url = URL.createObjectURL(new Blob([`\ufeff${lines.map((l) => l.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv' }));
  h('a', { href: url, download: `${name}-${when}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 10e3);
  kit.say('Downloaded. Look in the Downloads folder of this device.');
}
/** The month's register: one line a person, then one line for each prayer time. */
function csv() {
  sheet('prayer-register', [['Name', 'Country', 'Expected', 'Present', 'Late', 'Absent', 'Excused', 'Hours in the room'], ...G.people.map((p) => { const n = tally(p); return [p.name, p.country, n.all, n.present, n.late, n.absent, n.excused, (n.mins / 60).toFixed(2)]; }), [],
    ['Name', 'Start (GMT)', 'Length (hours)', 'Leading', 'Result', 'Minutes in the room', 'Minutes after the start', 'Set by an administrator'], ...G.people.flatMap((p) => p.turns.map((t) => [p.name, new Date(+new Date(t.at) + (t.from || 0) * HOUR).toISOString().slice(0, 16).replace('T', ' '), t.len, t.lead ? 'yes' : '', SAY[t.state], t.mins, t.in ?? '', t.fixed ? 'yes' : '']))]);
}

// ---- allowances: what each half of the month comes to, in units, for administrators -------------------------------

let A = null; let half = new Date().getUTCDate() <= 15 ? 1 : 2;
const lastDay = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
const payment = (n = A.half, m = A.month) => `${n === 1 ? '1 – 15' : `16 – ${lastDay(m)}`} ${monthName(m)}`;
const FULL = { weekdays: 'every weekday', weekend: 'every Saturday and Sunday', daily: 'every day' };
const money = (n, currency) => { try { return new Intl.NumberFormat([], { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: currency === 'USD' ? 2 : 0 }).format(n); } catch { return `${n} ${currency}`; } };
async function allowances(body = {}, done = '') {
  try { A = await kit.ask('/allowances', { do: 'see', month, half, ...body }); drawAllowances(); if (done) kit.say(done); return true; } catch (err) {
    if (!A) $('pRows').replaceChildren(h('li', {}, `The allowances did not load: ${err.message}`)); else kit.say(err.message, true);
    return false;
  }
}
/** Everyone with units belongs to one prayer watch: what is wrong, in words, or nothing. From the timetable as it is now. */
function watchWarning(p) {
  if (!V?.slots) return '';
  const ids = V.slots.filter((s) => s.leaderId === p.uid || s.people?.some((x) => x.uid === p.uid)).map((s) => s.id);
  if (!ids.length) return 'No prayer watch yet. Everyone with units must belong to one.';
  const held = grouped(ids).map(said).join('; ');
  if (new Set(ids.map((id) => id.slice(2))).size > 1) return `In more than one prayer watch: ${held}. Everyone with units belongs to one only.`;
  const due = watches(ids[0], p.group);
  return p.pray && !(due.length === ids.length && due.every((id) => ids.includes(id))) ? `Their watch is ${held}, but a full month is set to ${FULL[p.group]}. Change one to match the other.` : '';
}
function drawAllowances() {
  const set = A.approved || A.settings; const own = (n) => money(n, set.currency); const usd = (n) => (set.currency === 'USD' ? '' : money(n, 'USD'));
  const warned = (p) => (A.approved ? '' : watchWarning(p)); const on = new Set(A.marked); const sum = (k) => A.rows.reduce((n, x) => n + x[k], 0);
  $('pHalf').replaceChildren(...[1, 2].map((n) => { const o = h('option', { value: n }, `${payment(n)}${{ approved: ' (approved)', waiting: ' (waiting for you to approve)', none: ' (nobody to pay)' }[A.halves?.[n - 1]] || ''}`); o.selected = n === A.half; return o; }));
  $('pMonth').textContent = `${payment()}${A.approved ? `: approved on ${new Date(A.approved.at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}` : A.halves?.[A.half - 1] === 'none' ? ': nobody had begun to serve by then' : A.over ? ': waiting for you to approve' : ': so far, not finished yet'}`;
  $('pRows').replaceChildren(...A.rows.map((p) => h('li', {},
    h('strong', {}, p.name),
    h('span', { class: 'altar__sum' }, h('b', {}, own(p.amount)), h('span', {}, `${p.units} ${p.units === 1 ? 'unit' : 'units'}`), usd(p.dollars) ? h('span', {}, usd(p.dollars)) : null),
    p.pray ? h('span', { class: 'members__small' }, `${p.present + p.late} of ${p.times} prayer times kept in these days${[p.late ? `${p.late} late` : '', p.absent ? `${p.absent} absent` : '', p.excused ? `${p.excused} excused` : '', p.skip ? `${p.skip} not counted` : ''].filter(Boolean).map((t) => `, ${t}`).join('')}`) : null,
    h('span', { class: 'members__small' }, [p.pray ? `${p.pray} for a full month (${FULL[p.group]})` : '', p.fixed ? `${p.fixed} always given, half in each payment` : ''].filter(Boolean).join(' · ')),
    p.settled ? h('span', { class: 'members__small' }, `Includes ${p.settled > 0 ? 'another' : 'a deduction of'} ${Math.abs(p.settled)} ${Math.abs(p.settled) === 1 ? 'unit' : 'units'} to put the first payment right`) : null,
    warned(p) ? h('span', { class: 'altar__flag' }, warned(p)) : null,
    p.pray && !on.has(p.uid) && !A.approved ? h('span', { class: 'altar__flag' }, 'Not on the register, so no prayer time is counted. Tick their name under “Who is on the register” above.') : null)));
  $('pTotal').hidden = !A.rows.length;
  $('pTotal').replaceChildren(h('strong', {}, `Total: ${own(sum('amount'))}`), ` · ${many(Math.round(sum('units') * 100) / 100, 'unit')}${usd(1) ? ` · ${usd(Math.round((sum('amount') / set.rate) * 100) / 100)}` : ''}`);
  $('pNone').hidden = A.rows.length > 0 || A.people.length > 0;
  $('pApprove').hidden = Boolean(A.approved) || !A.over || !A.rows.length; $('pUndo').hidden = !A.approved; $('pCsv').hidden = !A.rows.length;
  const f = $('pSettings'); if (!f.contains(document.activeElement)) for (const k of ['unit', 'currency', 'rate', 'late', 'excused']) f.elements[k].value = A.settings[k];
  $('pUnit').textContent = A.settings.unit && A.settings.currency !== 'USD' ? `One unit is ${money(A.settings.unit, A.settings.currency)}, about ${money(A.settings.unit / A.settings.rate, 'USD')}.` : '';
  const pick = $('pWho'); const was = pick.value; const has = new Map(A.people.map((p) => [p.uid, p]));
  pick.replaceChildren(h('option', { value: '' }, 'Choose a member'), ...[...kit.people()].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((p) => h('option', { value: p.uid }, `${p.name}${has.has(p.uid) ? ` (${many(Math.round((has.get(p.uid).pray + has.get(p.uid).fixed) * 100) / 100, 'unit')})` : ''}`)));
  pick.value = was; $('pRemove').hidden = !has.has(was);
}
function pickAllowance() {
  const p = A?.people.find((x) => x.uid === $('pWho').value); const f = $('pPerson').elements;
  f.pray.value = p ? p.pray : ''; f.fixed.value = p ? p.fixed : 0; f.group.value = p?.group || 'weekdays'; $('pRemove').hidden = !p;
}
function allowanceSheet() {
  const set = A.approved || A.settings;
  sheet('allowances', [['Name', 'Units', set.currency, 'USD', 'Prayer times in these days', 'On time', 'Late', 'Absent', 'Excused', 'Not counted', 'Units for a full month', 'Units always given in a month', 'Units to put the first payment right'],
    ...A.rows.map((p) => [p.name, p.units, p.amount, p.dollars, p.pray ? p.times : '', p.present, p.late, p.absent, p.excused, p.skip, p.pray, p.fixed, p.settled || '']), [],
    ['Payment for', payment()],     ['One unit', set.unit, set.currency], [`${set.currency} for one US dollar`, set.rate], [A.approved ? 'Approved' : 'Not approved', A.approved?.at.slice(0, 10) || '']], `${A.month}-${A.half === 1 ? '01-to-15' : `16-to-${lastDay(A.month)}`}`);
}

// ---- drawing ------------------------------------------------------------------------------------------------------

function draw() {
  if (!V) return;
  // Everything is drawn afresh, so whoever uses a keyboard or a screen reader is put back on the button they were on.
  const was = document.activeElement; const spot = was?.matches?.('button') && was.closest('#tAltar [id], #tRequests [id], #mTimes'); const label = spot && (was.getAttribute('aria-label') || was.textContent);
  redraw();
  if (spot && !was.isConnected) [...($(spot.id)?.querySelectorAll('button') || [])].find((b) => (b.getAttribute('aria-label') || b.textContent) === label)?.focus({ preventScroll: true });
}
function redraw() {
  $('aJump').hidden = !kit.admin;
  for (const b of $('mTabs').children) b.hidden = !allowed(b.dataset.tab);
  $('mTabs').hidden = [...$('mTabs').children].filter((b) => !b.hidden).length < 2;
  drawHome(); drawTimes(); if (!$('mTimes').hidden) { drawNudge(); loadMail(); }
  if (V.slots) { gateAltar(); drawMine(); drawBoard(); drawGlance(); drawAdmin(); }
  drawRequests();
  if (guides) gate('gGate', 'guide', V.guideOpen, 'the daily prayer guide');
}

/** Coming back to a page left open: what an administrator has changed since, and the guide of the new day. */
let asked = 0; let seenOn = new Date().getDate();
async function refresh() {
  const now = new Date().getDate(); if (now !== seenOn) { seenOn = now; guideDay = now; if (shown() === 'guide') guide(); }
  if (Date.now() - asked < 5 * 60e3 || changing || managing) return;
  asked = Date.now(); const who = kit;
  try { const v = await kit.ask('/altar', { do: 'see' }); if (kit === who && !busy) { V = v; remember(); draw(); } } catch { /* the page keeps what it had */ }
  refreshClaims();
}
/** Whether this person has a watch, kept on the device, so that a failure to load is never taken for having none. */
const SERVES = 'ga-watch';
function remember() { document.body.classList.toggle('has-watch', Boolean(V.mine?.length || V.leads?.length)); try { if (V.mine?.length || V.leads?.length) localStorage.setItem(SERVES, kit.user.uid); else if (localStorage.getItem(SERVES) === kit.user.uid) localStorage.removeItem(SERVES); } catch { /* private browsing */ } }
const serves = () => { try { return localStorage.getItem(SERVES) === kit.user.uid; } catch { return false; } };

let wired = false;
function wire() {
  if (wired) return; wired = true;
  for (const b of $('mTabs').children) b.addEventListener('click', () => open(b.dataset.tab, false));
  window.addEventListener('hashchange', () => { if (V && TABS[location.hash.slice(1)]) open(location.hash.slice(1)); });
  for (const b of $('aModes').children) b.addEventListener('click', () => { mode = b.dataset.mode; managing = ''; draw(); });
  $('mKeyShow')?.addEventListener('click', showKey);
  $('kForm').addEventListener('submit', (e) => { e.preventDefault(); document.activeElement?.blur(); keyState({ do: 'save', key: $('kKey').value }, 'The host key is saved.'); });
  $('kRemove').addEventListener('click', () => { if (confirm('Remove the host key? Leaders will not be able to use it until you enter it again.')) keyState({ do: 'remove' }, 'The host key is removed.'); });
  setInterval(() => { if (V && !document.hidden && !busy) drawTimes(); }, 30e3); // "in 25 minutes" keeps counting
  const waiting = () => { if (V?.admin && !document.hidden && !busy && shown() === 'altar') refreshList(); }; // somebody invited may have just asked
  setInterval(waiting, 60e3); document.addEventListener('visibilitychange', waiting);
  document.addEventListener('visibilitychange', () => { if (V && !document.hidden && !busy) { drawTimes(); refresh(); } });
  $('aJump').addEventListener('click', (e) => { const to = e.target.dataset.to; if (to) $(to).scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  $('aSettings').addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target.elements; const length = Number(f.hours.value); const first = Number(f.first.value);
    if (length !== V.length && !confirm(`Change every watch to ${many(length, 'hour')}? Members keep the watch that covers the hour they have now.`)) return;
    if (length === V.length && first !== (V.first || 0) && !confirm('Move every watch to these times? Anyone who has a watch, or leads one, moves with it. They are not sent a message.')) return;
    changing = null; managing = '';
    altar({ do: 'settings', length, first, places: f.places.value, most: f.most.value }, 'Saved.');
  });
  $('aLength').addEventListener('change', () => drawStarts(Number($('aLength').value), V.first || 0));
  $('gMonth').addEventListener('change', () => { month = $('gMonth').value; half = month === new Date().toISOString().slice(0, 7) && new Date().getUTCDate() <= 15 ? 1 : 2; opened = ''; register(); allowances(); });
  $('pHalf').addEventListener('change', async () => { const was = half; half = Number($('pHalf').value); if (!(await allowances())) { half = was; if (A) drawAllowances(); } });
  $('gCsv').addEventListener('click', csv);
  $('gWho').parentElement.addEventListener('toggle', () => { if (G) drawRegister(); }); // the list of members may have arrived since
  $('gRules').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements; document.activeElement?.blur(); register({ do: 'rules', late: f.late.value, stay: f.stay.value, notice: f.notice.value }, 'Saved. The whole register now follows these rules.'); });
  $('pCsv').addEventListener('click', allowanceSheet); $('pWho').addEventListener('change', pickAllowance);
  $('pPerson').parentElement.addEventListener('toggle', () => { if (A) drawAllowances(); });
  $('pApprove').addEventListener('click', () => { const wrong = A.rows.filter(watchWarning).length; if (confirm(`${wrong ? `${many(wrong, 'person has', 'people have')} a warning about their prayer watch. ` : ''}Approve the allowances for ${payment()}? The figures are then kept as they are now. Nothing is paid from here.`)) allowances({ do: 'approve', month: A.month, half: A.half }, 'Approved. Download it to make the payments.'); });
  $('pUndo').addEventListener('click', () => { if (confirm(`Take back the approval for ${payment()}? It is then worked out again from the register as it is now.`)) allowances({ do: 'unapprove', month: A.month, half: A.half }, 'The approval is taken back.'); });
  $('pSettings').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements; document.activeElement?.blur(); allowances({ do: 'settings', unit: f.unit.value, currency: f.currency.value.trim().toUpperCase(), rate: f.rate.value, late: f.late.value, excused: f.excused.value }, 'Saved.'); });
  $('pPerson').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements; if (!f.who.value) { kit.say('Please choose a member first.', true); return; } allowances({ do: 'person', uid: f.who.value, pray: f.pray.value || 0, fixed: f.fixed.value || 0, group: f.group.value }, 'Saved.'); });
  $('pRemove').addEventListener('click', async () => { if (confirm('Take away this person\'s units? Payments already approved do not change.') && await allowances({ do: 'person', uid: $('pWho').value, on: false }, 'Removed.')) pickAllowance(); });
  $('aAlert').addEventListener('change', (e) => altar({ do: 'alert', on: e.target.checked }, e.target.checked ? 'You will be told when the room is empty. Turn reminders on for this device too.' : 'You will not be told.'));
  $('hNoticeForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    if (await altar({ do: 'notice', title: f.elements.title.value, text: f.elements.text.value, days: f.elements.days.value, push: f.elements.push.checked }, 'Your notice is up.')) f.reset();
  });
  $('rForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const who = f.elements.who.value;
    if (await requests({ do: 'ask', text: f.elements.text.value, anon: f.elements.anon.checked, who }, who === 'leaders' ? 'Your request is with the leaders.' : 'Thank you. An administrator reads each request before members see it.')) f.reset();
  });
}

/** Called each time a member's home is shown. */
export async function startAltar(lent) {
  kit = lent; V = null; R = null; Q = null; $('vList').replaceChildren(); $('rList').replaceChildren(); $('rQueue').replaceChildren(); $('rNone').hidden = true; $('rForm').reset(); asked = Date.now(); G = null; A = null; opened = ''; changing = null; managing = ''; $('mTimes').hidden = true; $('mNudge').hidden = true; M = null; mailAsked = ''; phoneOn = null; nudged = false; if ($('mKey')) { $('mKey').hidden = true; $('mKeyBox').hidden = true; $('mKeyShow').hidden = false; $('mKeyText').textContent = ''; } // never the last person's
  wire();
  $('mTabs').hidden = true;
  startClaims({ h, link, button, kit, said, listed: () => drawGlance(), brief: ({ slot: id, days, hours }) => `${range(id, days, hours)}, ${dayNames(id, days, 'short', hours)}${inGmt(id, days, hours)}`, range, many, grouped, minute, reload: async () => { try { V = await kit.ask('/altar', { do: 'see' }); draw(); } catch { /* the page keeps what it had */ } register(); allowances(); } });
  for (const [k, id] of Object.entries(TABS)) $(id).hidden = k !== 'home';
  try { V = await kit.ask('/altar', { do: 'see' }); } catch (err) {
    // Members lose nothing they had: the rest of the page works. An administrator is told why.
    if (serves()) {
      $('mTimes').replaceChildren(h('div', {}, h('h2', {}, 'Your prayer times did not load'), h('p', {}, 'You can still join the Prayer Room below.')), button('Try again', () => location.reload()));
      $('mTimes').hidden = false;
    }
    if (kit.admin) kit.say(err.code === 'rules' ? 'The prayer altar is ready, but its access rules still have to be published in Firebase (see the to-do list).' : `The prayer altar did not load: ${err.message}`, true);
    return { serving: serves() };
  }
  const wanted = TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
  draw();
  remember();
  open(wanted, wanted !== 'home'); // the first tab is marked too
  if (kit.admin) keyState();
  if (V.slots) { drawReminders(); drawRecord().catch(() => {}); }
  return { serving: Boolean(V.mine?.length || V.leads?.length), redraw: drawTimes };
}
export const altarTab = shown;
