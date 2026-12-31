/* Serving on a watch, in the members' area: somebody invited by a private link chooses their role and one watch, and an
   administrator confirms it. Decided by the bridge (bridge/claims.js). Page markup: scripts/lib/altar.js. */

const $ = (id) => document.getElementById(id);
const KEY = 'ga-serve'; // the link's code, kept on this device until the person is confirmed, through signing in
let t = null; // what altar.js lends us: { h, link, button, kit, said, brief, grouped, minute, reload }
let C = null; // for the person invited
let L = null; // for administrators

/** The code comes after the #, so that it never reaches a server's log, ours or anybody's. */
function take() {
  const m = /^#serve=([a-f0-9]{32})$/.exec(location.hash); if (!m) return false;
  try { localStorage.setItem(KEY, m[1]); } catch { /* private browsing: it works until the page is closed */ }
  take.code = m[1]; history.replaceState(null, '', location.pathname + location.search);
  return true;
}
const code = () => { try { return localStorage.getItem(KEY) || take.code || ''; } catch { return take.code || ''; } };
const forget = () => { take.code = ''; try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } };
if (take() || code()) $('cInvite').hidden = false;
window.addEventListener('hashchange', () => { if (take()) location.reload(); });

async function call(body, done) {
  try {
    const answer = await t.kit.ask('/claims', { ...body, code: code() });
    if (answer.waiting) L = answer; else C = answer;
    if (done) t.kit.say(done);
    return true;
  } catch (err) {
    t.kit.say(err.message, true);
    if (err.code === 'full') try { C = await t.kit.ask('/claims', { do: 'see', code: code() }); drawTimesFor(); } catch { /* the page keeps what it had */ }
    return false;
  }
}

// ---- the person invited -------------------------------------------------------------------------------------------

/** The times for the chosen role, in the visitor's own hours; those that are gone cannot be picked. */
function drawTimesFor() {
  const box = $('cTime'); const was = box.value; const role = $('cRole').value; const { h } = t;
  const part = (days, label) => h('optgroup', { label }, C.times.filter((x) => x.days === days).sort((a, b) => t.minute(a) - t.minute(b)).map((x) => {
    const gone = x.closed.includes(role); return h('option', { value: `${x.days}|${x.slot}`, disabled: gone }, `${t.brief(x)}${gone ? ' (taken)' : ''}`);
  }));
  box.replaceChildren(h('option', { value: '' }, role ? 'Choose your prayer watch' : 'Choose your role first'), ...(role ? [part('weekdays', 'Weekdays'), part('weekend', 'Weekend')] : []));
  box.value = was; if (!box.value || box.selectedOptions[0]?.disabled) box.value = '';
}
let changing = false;
function drawMine() {
  const box = $('cCard'); const mine = C?.mine; const { h, link } = t;
  $('cInvite').hidden = true; $('cRetry').hidden = true;
  if (mine?.state === 'confirmed') { forget(); box.hidden = true; return; }
  box.hidden = !mine && !C?.invited && !code();
  if (box.hidden) return;
  if (!mine && !C.invited) forget(); // said once
  const asking = C.invited && (!mine || mine.state === 'refused' || changing);
  $('cForm').hidden = !asking;
  const what = mine ? `${mine.title}${mine.slot ? `: ${t.said(mine)}` : ''}` : '';
  $('cState').replaceChildren(...(!mine ? [C.invited ? 'You have been invited to serve on the prayer watch. Choose your role and the one watch you will keep every week. An administrator then confirms it.' : 'This invitation is no longer open. Please ask for a new link.']
    : mine.state === 'refused' ? [`Your request (${what}) was not confirmed. Please speak to an administrator${C.invited ? ', or choose again below' : ''}.`]
      : [h('strong', {}, what), h('br'), 'Waiting for an administrator to confirm it. Your time will then appear at the top of this page. ',
        C.invited && !changing ? link('Change it', () => { changing = true; drawMine(); }) : null, ' ',
        link('Take it back', async () => { if (confirm('Take back your request? You can choose again afterwards.') && await call({ do: 'withdraw' }, 'Taken back.')) { changing = false; drawMine(); } })].filter(Boolean)));
  if (!asking) return;
  const pick = $('cRole'); const was = pick.value;
  pick.replaceChildren(h('option', { value: '' }, 'Choose your role'), ...C.roles.map((r) => h('option', { value: r.id, disabled: r.taken }, `${r.title}${r.taken ? ' (taken)' : r.leads ? ' (leads the watch)' : ''}`)));
  pick.value = was; if (!pick.value || pick.selectedOptions[0]?.disabled) pick.value = ''; drawTimesFor();
}

// ---- administrators -----------------------------------------------------------------------------------------------

const number = (n) => `${n} ${n === 1 ? 'unit' : 'units'}`;
function drawAdmin() {
  const { h, link, button } = t; const emails = new Map(t.kit.people().map((p) => [p.uid, p.email]));
  const act = (body, done) => async () => { if (await call(body, done)) { drawAdmin(); if (body.do === 'confirm') t.reload(); } };
  const line = (p) => [h('strong', {}, p.name), h('span', { class: 'members__small' }, [emails.get(p.uid), p.country].filter(Boolean).join(' · ')), h('span', {}, `${p.title || 'No role'}${p.slot ? `: ${t.said(p)}` : ''}${p.leads ? ', leading' : ''}`)];
  $('cRows').replaceChildren(...L.waiting.map((p) => h('li', {}, ...line(p),
    h('span', { class: 'members__small' }, `Confirming gives them ${number(p.pray)} for a full month of prayer times and ${number(p.fixed)} always, and puts them on the register.`),
    p.gives.length ? h('span', { class: 'altar__flag' }, `They give up what they have now: ${t.grouped(p.gives).map(t.said).join('; ')}.`) : null,
    p.only && !p.problem ? h('span', { class: 'altar__flag' }, `Only one person in the whole organization can be ${p.title}. Check the email address before you confirm.${p.rivals ? ` ${p.rivals === 1 ? 'Somebody else has' : `${p.rivals} others have`} asked for it too.` : ''}`) : null,
    p.problem ? h('span', { class: 'altar__flag' }, `${p.problem} Ask them to choose again.`) : null,
    h('span', { class: 'members__tools' }, p.problem ? null : button('Confirm', act({ do: 'confirm', uid: p.uid, at: p.at }, `${p.name} is confirmed.`), false, { 'aria-label': `Confirm ${p.name}` }),
      link('Do not confirm', () => { if (confirm(`Tell ${p.name} that this was not confirmed? They can choose again.`)) act({ do: 'refuse', uid: p.uid }, 'Not confirmed.')(); })))));
  $('cNone').hidden = L.waiting.length > 0; $('aJumpClaims').textContent = L.waiting.length ? `To confirm (${L.waiting.length})` : 'To confirm';
  $('cDone').parentElement.hidden = !L.confirmed.length; $('cDone').textContent = `Confirmed (${L.confirmed.length})`;
  $('cConfirmed').replaceChildren(...L.confirmed.map((p) => h('li', {}, ...line(p), h('span', { class: 'members__tools' }, link('Let them choose again', () => { if (confirm(`Let ${p.name} choose again with the link? They keep what they have until you confirm the new choice.`)) act({ do: 'again', uid: p.uid }, 'They can choose again.')(); })))));
  const url = L.code ? `${location.origin}${location.pathname}#serve=${L.code}` : '';
  $('cLinkText').textContent = !L.roles.length ? 'Add the roles below first.' : L.code ? 'The link is on. Send it privately, only to those you invite. Anyone who has it can ask, but nothing happens until you confirm.' : 'There is no link at the moment, so nobody can ask.';
  $('cLinkTools').replaceChildren(...(L.code ? [button('Copy the link', async () => { try { await navigator.clipboard.writeText(url); t.kit.say('Copied. Paste it into your message.'); } catch { prompt('Copy this link:', url); } }),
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
  $('cRole').addEventListener('change', drawTimesFor);
  $('cForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target.elements; const [days, slot] = f.time.value.split('|');
    if (!f.role.value || !slot) { t.kit.say('Please choose your role and your prayer watch.', true); return; }
    if (!f.agree.checked) { t.kit.say('Please tick the box about the record of your prayer times first.', true); return; }
    if (await call({ do: 'ask', role: f.role.value, days, slot, agreed: true }, 'Thank you. An administrator will confirm it.')) { changing = false; f.agree.checked = false; drawMine(); }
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
/** How long a watch lasts, for somebody who may not see the timetable yet. */
export const lengthOf = () => C?.length || L?.length || 3;

/** Each time a member's home is shown. Asks only when there is a link, so that nobody else waits for it. */
export async function startClaims(lent) {
  t = lent; C = null; L = null; changing = false; $('cForm').reset(); $('cCard').hidden = true; $('aClaims').hidden = true; $('cInvite').hidden = true; wire();
  if (!code()) return;
  await loadMine();
}
async function loadMine() {
  $('cRetry').disabled = true;
  try { C = await t.kit.ask('/claims', { do: 'see', code: code() }); drawMine(); } catch (err) {
    $('cCard').hidden = false; $('cForm').hidden = true; $('cRetry').hidden = false; $('cState').textContent = `Your invitation did not load. ${err.message}`;
  }
  $('cRetry').disabled = false;
}
/** Coming back to a page left open: has an administrator confirmed it since? */
export async function refreshClaims() {
  if (!t || C?.mine?.state !== 'waiting' || changing) return;
  try { C = await t.kit.ask('/claims', { do: 'see', code: code() }); drawMine(); } catch { /* the page keeps what it had */ }
}
