/* Serving on a watch, in the members' area: somebody invited by a private link chooses their role and one watch, and an
   administrator confirms it. Decided by the bridge (bridge/claims.js). Page markup: scripts/lib/altar.js. */

const $ = (id) => document.getElementById(id);
const KEY = 'ga-serve'; // the link's code, kept on this device until the person is confirmed, through signing in
const MEANT = 'ga-serve-for'; // and what it was made for
let t = null; // what altar.js lends us: { h, link, button, kit, said, brief, grouped, minute, reload }
let C = null; // for the person invited
let L = null; // for administrators

/** The code comes after the #, so that it never reaches a server's log, ours or anybody's. */
function take() {
  const m = /^#serve=([a-f0-9]{32})(?:-([a-f0-9]{8,32}))?(?:-(weekdays|weekend))?$/.exec(location.hash); if (!m) return false;
  take.code = m[1]; take.meant = `${m[2] || ''}|${m[3] || ''}`;
  try { localStorage.setItem(KEY, m[1]); localStorage.setItem(MEANT, take.meant); } catch { /* private browsing: it works until the page is closed */ }
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
const code = () => { try { return localStorage.getItem(KEY) || take.code || ''; } catch { return take.code || ''; } };
/** What the invitation was made for: a role, some days, both or neither. Only a help in choosing: an administrator still confirms. */
const meant = () => { let v = take.meant || ''; try { v = localStorage.getItem(MEANT) || v; } catch { /* as above */ } const [role = '', days = ''] = v.split('|'); return { role, days }; };
const forget = () => { take.code = ''; take.meant = ''; try { localStorage.removeItem(KEY); localStorage.removeItem(MEANT); } catch { /* nothing kept */ } };

// One step at a time, with everything else on the page put away (styles.css, .is-invited), until the request is sent.
const STEPS = {
  mSignedOut: [1, 'Sign in', 'You have been invited to serve on the prayer watch. There are three short steps. First, sign in. The easiest way is "Continue with Google".'],
  mLinkSent: [1, 'Open the email we sent you', 'Press the sign-in link in it, and carry on there.'],
  mConfirmEmail: [1, 'Confirm your email address', 'Type the address you gave us.'],
  mProfile: [2, 'Tell us your name and country', 'Fill in the three boxes, tick the box under them, then press Next.'],
  mHome: [3, 'Choose your prayer watch', 'This is the last step. Choose below, tick the box, then press "Send to an administrator".'],
};
take();
let bare = !code() && new URLSearchParams(location.search).has('invited'); // the sign-in email opened in another browser, which never saw the invitation
let panel = ''; let focus = Boolean(code()); let failed = false;
function steps() {
  const on = focus && Boolean(code()); const s = panel === 'mHome' && !C && !failed ? [3, 'One moment', 'Your invitation is loading.'] : STEPS[panel]; const lost = bare && !code() && (panel === 'mHome' || panel === 'mProfile');
  $('members').classList.toggle('is-invited', on); $('members').classList.toggle('is-lost', lost);
  document.body.classList.toggle('is-guided', on || C?.mine?.state === 'waiting');
  $('cInvite').hidden = !(on && s) && !lost; $('cPaste').hidden = !lost; $('cLaterRow').hidden = !(on && panel === 'mHome') && !lost;
  if (lost) { $('cStep').textContent = 'Your invitation'; $('cStepTitle').textContent = 'Paste your invitation link'; $('cStepHelp').textContent = 'You are signed in. One more thing: go to the message you were sent, press and hold the link in it, choose Copy, then come back and paste it here.'; } else if (on && s) { $('cStep').textContent = `Step ${s[0]} of 3`; $('cStepTitle').textContent = s[1]; $('cStepHelp').textContent = s[2]; }
}
if ($('cInvite')) {
  steps(); // before the first panel is drawn, so that it is drawn for somebody invited
  window.addEventListener('ga-panel', (e) => { panel = e.detail; if (panel === 'mSignedOut') { C = null; failed = false; focus = Boolean(code()); document.body.classList.remove('has-watch'); } steps(); });
  window.addEventListener('ga-admin', () => { focus = false; bare = false; steps(); });
  $('cLater').addEventListener('click', () => { focus = false; bare = false; steps(); });
  $('cPaste').addEventListener('submit', (e) => {
    e.preventDefault(); const m = /#serve=[a-f0-9]{32}(?:-[a-f0-9]{8,32})?(?:-(?:weekdays|weekend))?/.exec($('cPasted').value);
    if (!m) { $('cStepHelp').textContent = 'That is not the invitation link. Press and hold the link in your message, choose Copy, then paste it here.'; $('cPasted').focus(); return; }
    location.hash = m[0]; // read above, as if the link had been pressed
  });
}
window.addEventListener('hashchange', () => { if (take()) location.reload(); });

async function call(body, done) {
  try {
    const answer = await t.kit.ask('/claims', { ...body, code: code() });
    if (answer.waiting) L = answer; else C = answer;
    if (done) t.kit.say(done);
    return true;
  } catch (err) {
    t.kit.say(err.message, true);
    if (body.do === 'ask' && err.code && err.code !== 'offline') try { C = await t.kit.ask('/claims', { do: 'see', code: code() }); drawMine(); } catch { /* the page keeps what it had */ } // the role or the time may have gone since
    return false;
  }
}

// ---- the person invited -------------------------------------------------------------------------------------------

/** For how many hours: 0 until they say. Asked first, and never filled in for them, so that nobody thinks a whole watch is all there is. */
let span = 0;
const chosen = () => C.roles.find((r) => r.id === $('cRole').value);
const shorter = () => Boolean(chosen() && !chosen().leads && lengthOf() > 1); // whoever leads keeps the whole watch
function drawSpans() {
  $('cSpanRow').hidden = !shorter(); if (!shorter()) return;
  const all = lengthOf();
  $('cSpans').replaceChildren(...Array.from({ length: all }, (_, i) => i + 1).map((n) => t.h('button', { type: 'button', class: n === span ? 'is-on' : '', 'aria-pressed': n === span ? 'true' : 'false', onclick: () => { span = n; drawTimesFor(); [...$('cSpans').children][n - 1].focus({ preventScroll: true }); } }, t.h('strong', {}, t.many(n, 'hour')), t.h('small', {}, n === all ? 'The whole watch' : 'Part of a watch'))));
}
/** The times for the chosen role and number of hours, in the visitor's own time; those that are gone cannot be picked. */
function drawTimesFor() {
  const box = $('cTime'); const was = box.value; const role = $('cRole').value; const { h } = t; const all = lengthOf();
  drawSpans(); const ready = Boolean(role) && (!shorter() || span > 0); const n = shorter() ? span : all;
  const parts = Array.from({ length: all - n + 1 }, (_, a) => (n === all ? undefined : [a, a + n]));
  const gone = (x) => { const left = x.left?.[role]; const [a, b] = x.hours || [0, all]; return x.closed.includes(role) || Boolean(left && !Array.from({ length: b - a }, (_, i) => a + i).every((k) => left.includes(k))); };
  const times = ready ? C.times.flatMap((x) => parts.map((hours) => ({ ...x, hours }))) : []; const open = (days) => times.some((x) => x.days === days && !gone(x));
  const only = open(meant().days) ? meant().days : ''; // when those days are full, the others are shown too
  const part = (days, label) => (only && only !== days ? null : h('optgroup', { label }, times.filter((x) => x.days === days).sort((a, b) => t.minute(a) - t.minute(b)).map((x) => h('option', { value: `${x.days}|${x.slot}|${x.hours ? x.hours.join('-') : ''}`, disabled: gone(x) }, `${t.brief(x)}${gone(x) ? ' (taken)' : ''}`))));
  const any = open('weekdays') || open('weekend');
  box.replaceChildren(h('option', { value: '' }, !role ? 'Choose your role first' : !ready ? 'First choose how long, above' : any ? 'Choose your prayer time' : n > 1 && shorter() ? 'All taken: try fewer hours' : 'All taken: please tell whoever invited you'), ...(ready ? [part('weekdays', 'Weekdays'), part('weekend', 'Weekend')].filter(Boolean) : []));
  box.disabled = !ready; box.value = was; if (!box.value || box.selectedOptions[0]?.disabled) box.value = '';
  picked();
}
/** What is chosen in the list: the days, the watch, and the hours of it when not all of them. */
function wanted() { const [days, slot, x] = $('cTime').value.split('|'); return { days, slot, hours: x ? x.split('-').map(Number) : undefined }; }
/** The chosen time in full: a closed list on a phone cuts it short. */
function picked() { const x = wanted(); $('cPicked').textContent = x.slot ? `${t.said(x)}.` : ''; }
let changing = false;
function drawMine() {
  const box = $('cCard'); const mine = C?.mine; const { h, link } = t;
  $('cRetry').hidden = true;
  if (mine?.state === 'confirmed') { forget(); box.hidden = true; steps(); return; }
  box.hidden = !mine && !C?.invited && !code();
  if (!mine && !C?.invited) forget(); // said once
  const asking = C.invited && (!mine || mine.state === 'refused' || changing);
  focus = focus && asking; steps();
  if (box.hidden) return;
  $('cForm').hidden = !asking;
  const role = C.roles?.find((r) => r.id === meant().role && !r.taken); // the invitation names the role
  const what = mine ? `${mine.title}${mine.slot ? `: ${t.said(mine)}` : ''}` : '';
  $('cState').replaceChildren(...(!mine ? [C.invited ? (role ? h('span', {}, 'Your role: ', h('strong', {}, role.title), role.leads ? '. Choose the one watch you will lead every week.' : '. Choose how long you will pray, then your time. It is the same every week.') : 'Choose your role and the one watch you will keep every week.') : 'This invitation is no longer open. Please ask for a new link.']
    : mine.state === 'refused' ? [`Your request (${what}) was not confirmed. Please speak to an administrator${C.invited ? ', or choose again below' : ''}.`]
      : changing && C.invited ? [`You asked for ${what}. Choose again below. `, link('Keep it as it was', () => { changing = false; drawMine(); })]
      : [h('strong', {}, what), h('br'), 'Thank you, you have finished. There is nothing more to do. An administrator will confirm it, and your time will then appear at the top of this page. ',
        C.invited && !changing ? link('Change it', () => { changing = true; drawMine(); }) : null, ' ',
        link('Take it back', async () => { if (confirm('Take back your request? You can choose again afterwards.') && await call({ do: 'withdraw' }, 'Taken back.')) { changing = false; drawMine(); } })].filter(Boolean)));
  if (!asking) return;
  const pick = $('cRole'); const was = pick.value;
  pick.replaceChildren(h('option', { value: '' }, 'Choose your role'), ...C.roles.map((r) => h('option', { value: r.id, disabled: r.taken }, `${r.title}${r.taken ? ' (taken)' : r.leads ? ' (leads the watch)' : ''}`)));
  pick.value = role ? role.id : was; if (!pick.value || pick.selectedOptions[0]?.disabled) pick.value = ''; $('cRoleRow').hidden = Boolean(role); drawTimesFor();
}

// ---- administrators -----------------------------------------------------------------------------------------------

const number = (n) => `${n} ${n === 1 ? 'unit' : 'units'}`;
function drawAdmin() {
  t.listed();
  const { h, link, button } = t; const emails = new Map(t.kit.people().map((p) => [p.uid, p.email]));
  const act = (body, done) => async () => { if (await call(body, done)) { drawAdmin(); if (body.do === 'confirm') t.reload(); } };
  const line = (p) => [h('strong', {}, p.name), h('span', { class: 'members__small' }, [emails.get(p.uid), p.country].filter(Boolean).join(' · ')), h('span', {}, `${p.title || 'No role'}${p.slot ? `: ${t.said(p)}` : ''}${p.leads ? ', leading' : ''}`)];
  $('cRows').replaceChildren(...L.waiting.map((p) => h('li', {}, ...line(p),
    h('span', { class: 'members__small' }, `${p.hours ? `They keep ${p.hours[1] - p.hours[0]} of the ${lengthOf()} hours. ` : ''}Confirming gives them ${number(p.pray)} for a full month of prayer times and ${number(p.fixed)} always, and puts them on the register.`),
    p.gives.length ? h('span', { class: 'altar__flag' }, `They give up what they have now: ${t.grouped(p.gives).map(t.said).join('; ')}.`) : null,
    p.only && !p.problem ? h('span', { class: 'altar__flag' }, `Only one person in the whole organization can be ${p.title}. Check the email address before you confirm.${p.rivals ? ` ${p.rivals === 1 ? 'Somebody else has' : `${p.rivals} others have`} asked for it too.` : ''}`) : null,
    p.problem ? h('span', { class: 'altar__flag' }, `${p.problem} Ask them to choose again.`) : null,
    h('span', { class: 'members__tools' }, p.problem ? null : button('Confirm', act({ do: 'confirm', uid: p.uid, at: p.at }, `${p.name} is confirmed.`), false, { 'aria-label': `Confirm ${p.name}` }),
      link('Do not confirm', () => { if (confirm(`Tell ${p.name} that this was not confirmed? They can choose again.`)) act({ do: 'refuse', uid: p.uid }, 'Not confirmed.')(); })))));
  $('cNone').hidden = L.waiting.length > 0; $('aJumpClaims').textContent = L.waiting.length ? `To confirm (${L.waiting.length})` : 'To confirm';
  $('cDone').parentElement.hidden = !L.confirmed.length; $('cDone').textContent = `Confirmed (${L.confirmed.length})`;
  $('cConfirmed').replaceChildren(...L.confirmed.map((p) => h('li', {}, ...line(p), h('span', { class: 'members__tools' }, link('Let them choose again', () => { if (confirm(`Let ${p.name} choose again with the link? They keep what they have until you confirm the new choice.`)) act({ do: 'again', uid: p.uid }, 'They can choose again.')(); })))));
  const whom = $('cFor'); const who = whom.value; $('cForBox').hidden = !L.code;
  whom.replaceChildren(h('option', { value: '' }, 'Anyone: they choose their role'), ...L.roles.map((r) => h('option', { value: r.id }, `${r.title}${r.only && L.confirmed.some((p) => p.title === r.title) ? ' (somebody has this)' : ''}`))); whom.value = who; if (whom.selectedIndex < 0) whom.value = '';
  const url = () => `${location.origin}${location.pathname}#serve=${[L.code, whom.value, $('cForDays').value].filter(Boolean).join('-')}`;
  const copy = (text, done) => async () => { try { await navigator.clipboard.writeText(text()); t.kit.say(done); } catch { prompt('Copy this:', text()); } };
  const message = () => { const r = L.roles.find((x) => x.id === whom.value); return `Shalom. You are invited to serve on the GAIN prayer watch${r ? ` (${r.title})` : ''}.\n\nPress this link and follow the three short steps on the page:\n${url()}\n\nThis link is private. Please do not pass it on. God bless you.`; };
  $('cLinkText').textContent = !L.roles.length ? 'Add the roles below first.' : L.code ? 'The link is on. Send it privately, only to those you invite. Anyone who has it can ask, but nothing happens until you confirm.' : 'There is no link at the moment, so nobody can ask.';
  $('cLinkTools').replaceChildren(...(L.code ? [button('Copy the message', copy(message, 'Copied, with the link inside. Paste it into WhatsApp.')), link('Copy only the link', copy(url, 'Copied. Paste it into your message.')),
    link('Make a new link', () => { if (confirm('Make a new link? The old one stops working.')) act({ do: 'link', on: true }, 'The new link is ready.')(); }), link('Switch it off', act({ do: 'link', on: false }, 'The link is off.'))]
    : L.roles.length ? [button('Make the private link', act({ do: 'link', on: true }, 'The link is ready.'))] : []));
  const pick = $('cWhich'); const was = pick.value;
  pick.replaceChildren(h('option', { value: '' }, 'Add a new role'), ...L.roles.map((r) => h('option', { value: r.id }, r.title)));
  pick.value = was; if (pick.selectedIndex < 0) pick.value = '';
  $('cRemove').hidden = !pick.value;
}
function pickRole() {
  const r = L.roles.find((x) => x.id === $('cWhich').value); const f = $('cRoles').elements;
  f.title.value = r?.title || ''; for (const k of ['pray', 'weekend', 'fixed']) f[k].value = r ? r[k] : ''; f.leads.checked = Boolean(r?.leads); f.single.checked = Boolean(r?.single); f.only.checked = Boolean(r?.only); $('cRemove').hidden = !r;
}

let wired = false;
function wire() {
  if (wired) return; wired = true;
  $('cRetry').addEventListener('click', loadMine);
  $('cRole').addEventListener('change', drawTimesFor); $('cTime').addEventListener('change', picked);
  $('cForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target.elements; const { days, slot, hours } = wanted();
    if (!f.role.value || !slot) { t.kit.say(!f.role.value ? 'Please choose your role.' : shorter() && !span ? 'Please choose how long you will pray.' : 'Please choose your prayer time.', true); return; }
    if (!f.agree.checked) { t.kit.say('Please tick the box about the record of your prayer times first.', true); return; }
    $('cSend').disabled = true; t.kit.say('Sending…');
    if (await call({ do: 'ask', role: f.role.value, days, slot, hours, agreed: true }, 'Thank you. An administrator will confirm it.')) { changing = false; f.agree.checked = false; drawMine(); window.scrollTo(0, 0); }
    $('cSend').disabled = false;
  });
  $('cWhich').addEventListener('change', pickRole);
  $('cRoles').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target.elements;
    if (await call({ do: 'role', id: f.which.value, title: f.title.value, pray: f.pray.value || 0, weekend: f.weekend.value || 0, fixed: f.fixed.value || 0, leads: f.leads.checked, single: f.single.checked, only: f.only.checked }, 'Saved.')) { drawAdmin(); $('cWhich').value = ''; pickRole(); }
  });
  $('cRemove').addEventListener('click', async () => { if (confirm('Remove this role from the list? Those already confirmed keep what they have.') && await call({ do: 'role', id: $('cWhich').value, on: false }, 'Removed.')) { drawAdmin(); pickRole(); } });
}

/** For administrators, when they open the altar. */
export async function showClaims() {
  $('aClaims').hidden = false;
  try { L = await t.kit.ask('/claims', { do: 'list' }); drawAdmin(); } catch (err) { $('cRows').replaceChildren(t.h('li', {}, `The list did not load: ${err.message}`)); $('cNone').hidden = true; }
}
/** The same list on a page left open, so that a new request shows without loading the page again. Quiet when it fails, and never while something in the card is being filled in. */
let looked = 0;
export async function refreshList() {
  const busy = () => $('aClaims').contains(document.activeElement) && document.activeElement.matches('input, select');
  if (!t || !L || Date.now() - looked < 20e3 || busy()) return;
  looked = Date.now(); const lent = t;
  try { const l = await t.kit.ask('/claims', { do: 'list' }); if (t === lent && !busy()) { L = l; drawAdmin(); } } catch { /* the page keeps what it had */ }
}
/** Who serves and who has asked to, for the administrators' table of all the times; nothing until the list has come. */
export const serving = () => L && { roles: L.roles, confirmed: L.confirmed, waiting: L.waiting };
/** How long a watch lasts, for somebody who may not see the timetable yet. */
export const lengthOf = () => C?.length || L?.length || 3;

/** Each time a member's home is shown. Asks only when there is a link, so that nobody else waits for it. */
export async function startClaims(lent) {
  t = lent; C = null; L = null; changing = false; span = 0; failed = false; $('cForm').reset(); $('cCard').hidden = true; $('aClaims').hidden = true; wire();
  if (t.kit.admin) focus = false; // opening the link to try it must not put an administrator's page away
  steps();
  if (!code()) return;
  await loadMine();
}
async function loadMine() {
  $('cRetry').disabled = true;
  try { C = await t.kit.ask('/claims', { do: 'see', code: code() }); failed = false; drawMine(); } catch (err) {
    failed = true; steps();
    $('cCard').hidden = false; $('cForm').hidden = true; $('cRetry').hidden = false; $('cState').textContent = `Your invitation did not load. ${err.message}`;
  }
  $('cRetry').disabled = false;
}
/** Coming back to a page left open: has an administrator confirmed it since? */
export async function refreshClaims() {
  if (!t || C?.mine?.state !== 'waiting' || changing) return;
  try { C = await t.kit.ask('/claims', { do: 'see', code: code() }); if (C.mine?.state === 'confirmed') { forget(); location.reload(); return; } drawMine(); } catch { /* the page keeps what it had */ } // confirmed: the page is loaded again, now with their time and the room
}
