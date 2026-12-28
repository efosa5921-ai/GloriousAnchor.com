/* The prayer altar in the members' area: choosing, changing and leading watches, prayer requests, the daily guide,
   notices, reminders and each member's own record. Everything is decided by the bridge (bridge/altar.js); this page
   asks, and shows the answer. Page markup: scripts/lib/altar.js. */

const $ = (id) => document.getElementById(id);
const HOUR = 3600e3;
let kit = null; // what members.js lends us: { ask, say, explain, user, admin, people, record }
let V = null; // the last answer from the bridge
let R = null; // the last list of prayer requests
let changing = ''; // the watch being changed for another
let day = ''; // the weekday shown in the timetable
let managing = ''; // the watch an administrator has opened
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

/** The start of this week's (or the running) turn of a watch. */
function startOf(id, now = Date.now()) {
  const d = new Date(now); d.setUTCHours(Number(id.slice(2)), 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((Number(id[0]) - d.getUTCDay() + 7) % 7));
  if (+d + V.length * HOUR <= now) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}
const clock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const weekday = (d, style = 'long') => d.toLocaleDateString([], { weekday: style });
const range = (id) => { const a = startOf(id); return `${clock(a)} – ${clock(new Date(+a + V.length * HOUR))}`; };
const named = (id) => `${weekday(startOf(id))}, ${range(id)}`;
const running = (id) => +startOf(id) <= Date.now();
function until(d) {
  const m = Math.round((d - Date.now()) / 60e3);
  if (m <= 0) return 'now';
  if (m < 60) return `in ${many(m, 'minute')}`;
  if (m < 48 * 60) return `in ${many(Math.round(m / 60), 'hour')}`;
  return `in ${Math.round(m / 1440)} days`;
}
const slot = (id) => V.slots.find((s) => s.id === id);

// ---- asking the bridge --------------------------------------------------------------------------------------------

async function act(path, body, done = '') {
  if (busy) return false;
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
const allowed = (tab) => tab === 'home' || kit.admin || V?.[{ altar: 'open', requests: 'requestsOpen', guide: 'guideOpen' }[tab]];
function open(tab, scroll = true) {
  if (!V || !TABS[tab] || !allowed(tab)) tab = 'home';
  for (const [k, id] of Object.entries(TABS)) $(id).hidden = k !== tab;
  for (const b of $('mTabs').children) { const on = b.dataset.tab === tab; b.classList.toggle('is-on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  history.replaceState(null, '', tab === 'home' ? location.pathname : `#${tab}`);
  if (scroll) $('mTabs').scrollIntoView({ block: 'start', behavior: 'smooth' });
  if (tab === 'requests') requests({ do: 'see' });
  if (tab === 'guide') guide();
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

// ---- the watches --------------------------------------------------------------------------------------------------

function newsLine(n) {
  const when = V.slots.some((s) => s.id === n.slot) ? named(n.slot) : 'a watch';
  if (n.kind === 'moved') return n.from ? `Your watch has been changed. You are now on ${when}.` : `A place came free. You are now on ${when}.`;
  if (n.kind === 'leader') return `You have been asked to lead the watch on ${when}${n.daily ? ', and the same hour every day' : ''}. Your group is listed below.`;
  return `You are no longer on the watch on ${when}. Please choose another below.`;
}

function calendar() {
  // Written in universal time, as the watch is kept, so it stays right wherever the phone goes.
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const ids = [...V.mine.map((m) => m.id), ...V.leads.map((l) => l.id)];
  const events = ids.map((id) => { const a = startOf(id); return ['BEGIN:VEVENT', `UID:watch-${id}@gloriousanchor.com`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(a)}`, `DTEND:${stamp(new Date(+a + V.length * HOUR))}`, 'RRULE:FREQ=WEEKLY', 'SUMMARY:Prayer watch (GAIN prayer altar)', `DESCRIPTION:Join from ${location.origin}/members/`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Your prayer watch is about to begin', 'TRIGGER:-PT30M', 'END:VALARM', 'END:VEVENT'].join('\r\n'); });
  const file = new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Glorious Anchor//Prayer altar//EN', ...events, 'END:VCALENDAR', ''].join('\r\n')], { type: 'text/calendar' });
  const a = h('a', { href: URL.createObjectURL(file), download: 'prayer-watch.ics' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}

function drawMine() {
  const box = $('aMine');
  const bits = [];
  if (V.news.length) bits.push(h('div', { class: 'altar__news', role: 'status' }, V.news.map((n) => h('p', {}, newsLine(n))), link('Thank you, I have seen this', () => altar({ do: 'seen' }))));
  if (!V.mine.length && !V.leads.length) bits.push(h('p', {}, 'You have not chosen a watch yet. Pick a time below that you can keep every week.'));
  const list = h('ul', { class: 'altar__mine' });
  for (const m of [...V.mine].sort((a, b) => startOf(a.id) - startOf(b.id))) {
    const s = slot(m.id);
    const want = V.wants.find((w) => w.from === m.id);
    list.append(h('li', { class: changing === m.id ? 'is-changing' : '' },
      h('strong', {}, named(m.id)),
      h('span', { class: 'members__small' }, [running(m.id) ? 'On now' : until(startOf(m.id)).replace(/^in/, 'Next: in'), s.leader ? `led by ${s.leader}` : 'leader to be named'].join(' · ')),
      m.away ? h('span', { class: 'altar__flag' }, 'You have told us you will miss the next one. ', link('I can make it after all', () => altar({ do: 'away', slot: m.id, on: false }, 'Thank you. You are expected as usual.'))) : null,
      want ? h('span', { class: 'altar__flag' }, `Waiting to change to ${named(want.to)}. You keep this watch until a place comes free. `, link('Stop waiting', () => altar({ do: 'unwait', slot: want.to }, 'You have stopped waiting. Your watch is unchanged.'))) : null,
      h('span', { class: 'members__tools' },
        changing === m.id ? link('Keep this watch', () => { changing = ''; draw(); }) : link('Change', () => { changing = m.id; draw(); $('aBoard').scrollIntoView({ block: 'start', behavior: 'smooth' }); }),
        m.away ? null : link('I cannot make the next one', () => altar({ do: 'away', slot: m.id, on: true }, 'Thank you for telling us. Your leader can see it.')),
        link('Give up', () => { if (confirm(`Give up your watch on ${named(m.id)}? Someone else may take the place.`)) { if (changing === m.id) changing = ''; altar({ do: 'leave', slot: m.id }, 'You have given up that watch.'); } }))));
  }
  if (list.children.length) bits.push(list);
  for (const w of V.wants.filter((x) => !x.from)) bits.push(h('p', { class: 'altar__flag' }, `Waiting for a place on ${named(w.to)}. `, link('Stop waiting', () => altar({ do: 'unwait', slot: w.to }, 'You have stopped waiting.'))));
  if (V.mine.length || V.leads.length) bits.push(h('p', { class: 'members__small' }, link('Add my watches to my calendar', calendar)));
  box.replaceChildren(...bits);

  $('aLead').hidden = !V.leads.length;
  $('aLeads').replaceChildren(...V.leads.map((l) => h('div', { class: 'altar__group' },
    h('h3', {}, named(l.id)),
    l.people.length ? h('ul', { class: 'members__people' }, l.people.map((p) => h('li', {}, h('strong', {}, p.name), h('span', { class: 'members__small' }, [p.country, p.away ? 'will miss the next one' : ''].filter(Boolean).join(' · '))))) : h('p', { class: 'members__small' }, 'Nobody has chosen this watch yet.'))));
}

function drawBoard() {
  $('aChanging').hidden = !changing;
  if (changing) $('aChanging').replaceChildren(`Choose your new watch in place of ${named(changing)}. `, link('Keep the one I have', () => { changing = ''; draw(); }));
  // Watches grouped by the visitor's own weekday, starting with today.
  const days = Array.from({ length: 7 }, (_, i) => weekday(new Date(Date.now() + i * 24 * HOUR)));
  if (!days.includes(day)) day = days[0];
  const byDay = Object.fromEntries(days.map((d) => [d, []]));
  for (const s of V.slots) byDay[weekday(startOf(s.id))].push(s);
  const led = V.slots.filter((s) => s.leader).length; const kept = V.slots.filter((s) => s.n > 0 || s.leader).length;
  $('aCover').replaceChildren(h('strong', {}, `${kept} of ${V.slots.length}`), ` watches this week have someone praying; ${led} ${led === 1 ? 'has' : 'have'} a leader.`);
  $('aBar').style.width = `${Math.round((100 * kept) / V.slots.length)}%`;
  $('aDays').replaceChildren(...days.map((d, i) => h('button', { type: 'button', class: `altar__day${d === day ? ' is-on' : ''}`, 'aria-pressed': d === day ? 'true' : 'false', onclick: () => { day = d; managing = ''; draw(); } }, h('span', {}, weekday(new Date(Date.now() + i * 24 * HOUR), 'short')), h('small', {}, `${byDay[d].filter((s) => s.n || s.leader).length}/${byDay[d].length}`))));
  $('aDayName').textContent = day === days[0] ? `Today, ${day}` : day;
  const minute = (s) => { const d = startOf(s.id); return d.getHours() * 60 + d.getMinutes(); };
  $('aSlots').replaceChildren(...byDay[day].sort((a, b) => minute(a) - minute(b)).map(row));
}

function row(s) {
  const mine = V.mine.some((m) => m.id === s.id); const lead = V.leads.some((l) => l.id === s.id);
  const waiting = V.wants.some((w) => w.to === s.id); const full = s.n >= s.places;
  const actions = [];
  if (mine) actions.push(h('span', { class: 'altar__badge' }, 'Your watch'));
  else if (lead) actions.push(h('span', { class: 'altar__badge' }, 'You lead this'));
  else if (waiting) actions.push(h('span', { class: 'altar__badge altar__badge--wait' }, 'Waiting'));
  else if (changing) actions.push(button(full ? 'Ask to change' : 'Change to this', async () => { const from = changing; if (await altar({ do: 'move', from, slot: s.id }, () => (V.mine.some((m) => m.id === s.id) ? `Done. You are now on ${named(s.id)}.` : `That watch is full, so you are on the waiting list. You keep your present watch until a place comes free.`))) { changing = ''; draw(); } }, full, { 'aria-label': `${full ? 'Ask to change to' : 'Change to'} ${named(s.id)}` }));
  else if (full) actions.push(button('Wait for a place', () => altar({ do: 'wait', slot: s.id }, 'You are on the waiting list. We will move you in when a place comes free.'), true, { 'aria-label': `Wait for a place on ${named(s.id)}` }));
  else actions.push(button('Choose', () => altar({ do: 'take', slot: s.id }, () => `You are on the watch: ${named(s.id)}, every week. Thank you.`), false, { 'aria-label': `Choose ${named(s.id)}` }));
  const extra = [];
  if (V.pastor && !s.leader) extra.push(s.offered ? link('You have offered to lead. Withdraw', () => altar({ do: 'offer', slot: s.id, on: false }, 'Your offer is withdrawn.')) : link('Offer to lead this watch', () => altar({ do: 'offer', slot: s.id, on: true }, 'Thank you. An administrator will confirm it.')));
  if (V.admin) extra.push(link(managing === s.id ? 'Close' : `Manage${s.offers ? ` (${many(s.offers.length, 'offer')} to lead)` : ''}`, () => { managing = managing === s.id ? '' : s.id; draw(); }, { 'aria-expanded': managing === s.id ? 'true' : 'false' }));
  return h('li', { class: `altar__slot${running(s.id) ? ' is-now' : ''}${mine || lead ? ' is-mine' : ''}`, 'data-slot': s.id },
    h('div', { class: 'altar__what' },
      h('strong', {}, range(s.id), running(s.id) ? h('em', {}, ' on now') : null),
      s.name ? h('span', {}, s.name) : null,
      h('span', { class: 'members__small' }, s.leader ? `Led by ${s.leader}` : 'Leader to be named'),
      h('span', { class: 'members__small' }, full ? `Full (${s.places})${s.waiting ? `, ${s.waiting} waiting` : ''}` : `${s.n} of ${s.places} places taken`),
      extra.length ? h('span', { class: 'members__tools' }, extra) : null),
    h('div', { class: 'altar__do' }, actions),
    V.admin && managing === s.id ? manage(s) : null);
}

/** An administrator's tools for one watch. */
function manage(s) {
  const pastor = (p) => ['Pastor', 'Head of ministry'].includes(p.role) || (p.teams || []).includes('pastors');
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  const people = kit.people();
  const options = (list) => list.sort(byName).map((p) => { const o = h('option', { value: p.uid }, `${p.name}${p.country ? ` (${p.country})` : ''}`); o.selected = p.uid === s.leaderId; return o; });
  const pick = h('select', { id: 'aLeader' }, h('option', { value: '' }, 'No leader yet'), h('optgroup', { label: 'Pastors and heads of ministry' }, options(people.filter(pastor))), h('optgroup', { label: 'Other members' }, options(people.filter((p) => !pastor(p)))));
  if (!s.leaderId) pick.value = '';
  const daily = h('input', { type: 'checkbox', id: 'aDaily' });
  const name = h('input', { type: 'text', id: 'aName', maxlength: 60, value: s.name || '', placeholder: 'For example: Dawn watch' });
  const places = h('input', { type: 'number', id: 'aPlaces', min: 1, max: 100, value: s.own || '', placeholder: `${V.places} (the usual number)` });
  return h('div', { class: 'altar__manage' },
    s.offers ? h('div', {}, h('p', {}, h('strong', {}, 'Offers to lead')), h('ul', { class: 'members__people' }, s.offers.map((o) => h('li', {}, h('strong', {}, o.name), h('span', { class: 'members__tools' }, link('Accept', () => altar({ do: 'leader', slot: s.id, uid: o.uid }, `${o.name} now leads this watch.`)), link('Decline', () => altar({ do: 'refuse', slot: s.id, uid: o.uid }, 'Declined.'))))))) : null,
    h('label', { for: 'aLeader' }, 'Leader'), pick,
    h('label', { for: 'aName' }, 'Name of this prayer group ', h('span', { class: 'members__opt' }, '(optional)')), name,
    h('label', { for: 'aPlaces' }, 'Places ', h('span', { class: 'members__opt' }, '(leave empty for the usual number)')), places,
    h('label', { class: 'members__check' }, daily, h('span', {}, 'Do the same for this hour on all seven days')),
    button('Save this watch', async () => {
      const d = daily.checked; const uid = pick.value; const wanted = { name: name.value, places: places.value };
      if (await altar({ do: 'slot', slot: s.id, ...wanted, daily: d }) && (uid !== (s.leaderId || '') || d)) await altar({ do: 'leader', slot: s.id, uid, daily: d }, 'Saved.'); else if (!$('mStatus').textContent) kit.say('Saved.');
    }),
    h('p', { class: 'altar__sub' }, h('strong', {}, `On this watch: ${s.people.length}`)),
    s.people.length ? h('ul', { class: 'members__people' }, s.people.map((p) => h('li', {}, h('strong', {}, p.name), h('span', { class: 'members__small' }, [p.country, p.away ? 'will miss the next one' : ''].filter(Boolean).join(' · ')), h('span', { class: 'members__tools' }, link('Remove', () => { if (confirm(`Remove ${p.name} from this watch? They will be told.`)) altar({ do: 'drop', slot: s.id, uid: p.uid }, 'Removed.'); }))))) : null);
}

// ---- notices and the next watch, on the first tab -----------------------------------------------------------------

function drawHome() {
  const list = V.notices || [];
  $('hNotices').replaceChildren(...list.map((n) => h('div', { class: 'members__card altar__notice' },
    h('h2', {}, n.title), ...n.text.split('\n').filter(Boolean).map((t) => h('p', {}, t)),
    h('p', { class: 'members__small' }, new Date(n.at).toLocaleDateString([], { day: 'numeric', month: 'long' }), V.admin ? ' · ' : null, V.admin ? link('Take this notice down', () => { if (confirm('Take this notice down?')) altar({ do: 'unnotice', id: n.id }, 'Taken down.'); }) : null))));
  const next = $('hNext');
  const ids = V.slots ? [...V.mine.filter((m) => !m.away).map((m) => m.id), ...V.leads.map((l) => l.id)].sort((a, b) => startOf(a) - startOf(b)) : [];
  next.hidden = !V.slots || !(V.open || ids.length);
  if (next.hidden) return;
  next.replaceChildren(h('h2', {}, 'The prayer altar'), ids.length
    ? h('p', {}, running(ids[0]) ? 'Your watch is on now: ' : 'Your next watch: ', h('strong', {}, named(ids[0])), running(ids[0]) ? '' : ` (${until(startOf(ids[0]))})`)
    : h('p', {}, 'Prayer day and night, kept by our members. Choose a time you can keep each week.'),
  button(ids.length ? 'See my watches' : 'Choose my watch', () => open('altar'), ids.length > 0));
}

function drawAdmin() {
  $('aSetup').hidden = !V.admin; $('hNoticeForm').hidden = !V.admin;
  if (!V.admin) return;
  const f = $('aSettings');
  if (!f.contains(document.activeElement)) { f.elements.hours.value = String(V.length); f.elements.places.value = V.places; f.elements.most.value = V.most; }
  const offers = V.slots.filter((s) => s.offers); const bare = V.slots.filter((s) => !s.leader).length;
  $('aTodo').replaceChildren(
    h('p', {}, bare ? `${many(bare, 'watch', 'watches')} still ${bare === 1 ? 'needs' : 'need'} a leader.` : 'Every watch has a leader.', offers.length ? ` ${many(offers.reduce((n, s) => n + s.offers.length, 0), 'offer')} to lead ${offers.length === 1 ? 'is' : 'are'} waiting: ` : ''),
    ...offers.map((s) => h('p', { class: 'members__small' }, link(`${named(s.id)}: ${s.offers.map((o) => o.name).join(', ')}`, () => { day = weekday(startOf(s.id)); managing = s.id; draw(); document.querySelector(`[data-slot="${s.id}"]`)?.scrollIntoView({ block: 'center' }); }))));
  $('aAlert').checked = V.alertMe === true;
}

// ---- prayer requests ----------------------------------------------------------------------------------------------

function drawRequests() {
  gate('rGate', 'requests', V.requestsOpen, 'prayer requests');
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

async function drawReminders(note = '') {
  const box = $('aRemind');
  if (!canPush()) {
    box.replaceChildren(h('p', { class: 'members__small' }, /iPhone|iPad/.test(navigator.userAgent) ? 'To get reminders on an iPhone or iPad, press Share, then Add to Home Screen, and open Glorious Anchor from there. Or add your watches to your calendar above.' : 'This browser cannot show reminders. You can add your watches to your calendar instead.'));
    return;
  }
  let on = false;
  try { on = Notification.permission === 'granted' && localStorage.getItem(MINE) === kit.user.uid && Boolean(await (await navigator.serviceWorker.getRegistration('../'))?.pushManager.getSubscription()); } catch { /* treated as off */ }
  box.replaceChildren(
    h('p', {}, on ? 'Reminders are on for this device: half an hour before your watch, and when a place comes free.' : 'Get a reminder on this device half an hour before your watch.'),
    button(on ? 'Turn reminders off' : 'Remind me on this device', on ? off : switchOn, on),
    ...(note ? [h('p', { class: 'members__small', role: 'status' }, note)] : []));
}
async function switchOn() {
  const b = $('aRemind').querySelector('.btn'); b.disabled = true;
  try {
    if (await Notification.requestPermission() !== 'granted') { drawReminders('Notifications are blocked for this site. Allow them in your phone or browser settings, then try again.'); return; }
    const { key } = await kit.ask('/device', { do: 'key' });
    const { pushManager } = await worker();
    const old = await pushManager.getSubscription();
    if (old && text64(old.options.applicationServerKey || new ArrayBuffer(0)) !== key) await old.unsubscribe();
    const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
    const answer = await kit.ask('/device', { do: 'on', endpoint: sub.endpoint, p256dh: text64(sub.getKey('p256dh')), auth: text64(sub.getKey('auth')), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    localStorage.setItem(MINE, kit.user.uid);
    drawReminders(answer.sent ? 'We have sent you one now, so you can see that it works.' : 'Saved, but the first message did not go through. If none arrives before your watch, switch reminders off and on again.');
  } catch (err) { drawReminders(err.code ? err.message : 'Reminders could not be switched on. Please try again, or use your calendar.'); }
}
async function off() {
  try {
    const sub = await (await navigator.serviceWorker.getRegistration('../'))?.pushManager.getSubscription();
    if (sub) { await kit.ask('/device', { do: 'off', endpoint: sub.endpoint }); await sub.unsubscribe(); }
    localStorage.removeItem(MINE);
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
  for (const id of [...V.mine.map((m) => m.id), ...V.leads.map((l) => l.id)]) for (let a = +startOf(id) - (running(id) ? 0 : 7 * 24 * HOUR); a > now - 30 * 24 * HOUR; a -= 7 * 24 * HOUR) {
    const b = a + V.length * HOUR;
    if (visits.reduce((n, v) => n + Math.max(0, Math.min(b, end(v)) - Math.max(a, +new Date(v.joinAt))), 0) >= 10 * 60e3) kept++;
  }
  const hours = Math.floor(total / 3600); const minutes = Math.round((total % 3600) / 60);
  $('aRecordText').textContent = `In the last thirty days you prayed with us on ${many(days, 'day')}, for ${hours ? `${many(hours, 'hour')} ` : ''}${many(minutes, 'minute')} in all${kept ? `, and kept ${many(kept, 'watch', 'watches')}` : ''}.`;
}

// ---- drawing ------------------------------------------------------------------------------------------------------

function draw() {
  if (!V) return;
  for (const b of $('mTabs').children) b.hidden = !allowed(b.dataset.tab);
  $('mTabs').hidden = [...$('mTabs').children].filter((b) => !b.hidden).length < 2;
  drawHome();
  if (V.slots) { gate('aGate', 'altar', V.open, 'the prayer altar'); drawMine(); drawBoard(); drawAdmin(); }
  drawRequests();
  if (guides) gate('gGate', 'guide', V.guideOpen, 'the daily prayer guide');
}

let wired = false;
function wire() {
  if (wired) return; wired = true;
  for (const b of $('mTabs').children) b.addEventListener('click', () => open(b.dataset.tab, false));
  window.addEventListener('hashchange', () => { if (V && TABS[location.hash.slice(1)]) open(location.hash.slice(1)); });
  $('aSettings').addEventListener('submit', (e) => {
    e.preventDefault(); const f = e.target.elements; const length = Number(f.hours.value);
    if (length !== V.length && !confirm(`Change every watch to ${many(length, 'hour')}? Members keep the watch that covers the hour they have now.`)) return;
    changing = ''; managing = '';
    altar({ do: 'settings', length, places: f.places.value, most: f.most.value }, 'Saved.');
  });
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
  kit = lent; V = null; R = null; changing = ''; managing = '';
  wire();
  $('mTabs').hidden = true;
  for (const [k, id] of Object.entries(TABS)) $(id).hidden = k !== 'home';
  try { V = await kit.ask('/altar', { do: 'see' }); } catch (err) {
    // Members lose nothing they had: the rest of the page works. An administrator is told why.
    if (kit.admin) kit.say(err.code === 'rules' ? 'The prayer altar is ready, but its access rules still have to be published in Firebase (see the to-do list).' : `The prayer altar did not load: ${err.message}`, true);
    return;
  }
  const wanted = TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
  draw();
  if (wanted !== 'home') open(wanted);
  if (V.slots) { drawReminders(); drawRecord().catch(() => {}); }
}
export const altarTab = shown;
