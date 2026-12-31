/* Members' area: sign in, profile, members' home. Talks to the owner's Firebase project straight from the browser;
   firestore.rules decides what each signed-in person may read and write. Page markup: scripts/lib/members.js. */
import { initializeApp } from './vendor/firebase-app.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, sendSignInLinkToEmail,
  isSignInWithEmailLink, signInWithEmailLink, signOut, deleteUser,
} from './vendor/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, where, serverTimestamp,
} from './vendor/firebase-firestore-lite.js';

import { startAltar } from './altar.js';

const M = window.MEMBERS || {};
const $ = (id) => document.getElementById(id);
const EMAIL_KEY = 'ga-signin-email';
const TEAMS = M.teams || [];
const TEAM_LABELS = Object.fromEntries(TEAMS.map((t) => [t.key, t.label]));
const NEEDS_APPROVAL = TEAMS.filter((t) => t.approval).map((t) => t.key); // teams whose links only approved people see
const PANELS = ['mSignedOut', 'mLinkSent', 'mConfirmEmail', 'mProfile', 'mRetry', 'mHome'];

const app = initializeApp(M.config);
const auth = getAuth(app);
const db = getFirestore(app);
if (M.emulator) {
  connectAuthEmulator(auth, `http://${M.emulator.auth}`, { disableWarnings: true });
  const [host, port] = M.emulator.firestore.split(':');
  connectFirestoreEmulator(db, host, Number(port));
}

let profile = null; // the signed-in member's saved profile
let isAdmin = false;
let groups = [];
let approval = { teams: [], declined: [] }; // what an administrator has decided about this member's team requests
let marks = {}; // administrators only: every member's approvals, by account id
let people = []; // administrators only: every member's profile
let handlingLink = false;
let after = null; // what to tell the visitor once they are signed out: { text, bad }

function show(id, message = '') {
  for (const p of PANELS) if ($(p)) $(p).hidden = p !== id;
  $('members').classList.toggle('is-home', id === 'mHome'); // the welcome banner takes the place of the page heading
  say(message);
  window.dispatchEvent(new CustomEvent('ga-panel', { detail: id })); // claims.js shows somebody invited which step this is
  // A panel that has just appeared starts at its heading, not wherever the last one was scrolled to.
  if (id) window.scrollTo(0, 0);
}
/** Has this person come by a private invitation, and not finished it? They are asked only for what it needs. */
const invited = () => $('members').classList.contains('is-invited');
function say(message, bad = false) {
  const s = $('mStatus');
  s.textContent = message;
  s.hidden = !message;
  s.classList.toggle('members__status--bad', bad);
}

/** Plain words for the errors people actually meet. */
function explain(err) {
  const code = String(err?.code || '');
  if (code.includes('popup-closed') || code.includes('cancelled-popup')) return 'The Google window was closed before sign-in finished. Please try again.';
  if (code.includes('popup-blocked')) return 'Your browser blocked the Google window. Allow pop-ups for this site, or use the email link instead.';
  if (code.includes('invalid-action-code') || code.includes('expired-action-code')) return 'That sign-in link has expired or was already used. Enter your email to get a new one.';
  if (code.includes('invalid-email')) return 'That email address does not look right. Please check it.';
  if (code.includes('network-request-failed') || code === 'unavailable') return 'We could not reach the sign-in service. Check your connection and try again.';
  if (code.includes('too-many-requests') || code.includes('quota')) return 'Too many tries just now. Please wait a few minutes and try again.';
  if (code.includes('unauthorized-domain') || code.includes('operation-not-allowed')) return 'Sign-in is not switched on for this site yet. Please tell us so we can fix it.';
  if (code.includes('permission-denied')) return 'That was not allowed. Please sign out, sign in again and retry.';
  return 'Something went wrong. Please try again in a moment.';
}

/** Shows on the button just pressed that its work is being done, until it is (styles.css, aria-busy). */
let pressed = null;
document.addEventListener('click', (e) => { pressed = e.target.closest?.('button'); setTimeout(() => { pressed = null; }); }, true);
function working(promise) {
  const b = pressed; if (!b) return promise;
  b.setAttribute('aria-busy', 'true');
  return promise.finally(() => b.removeAttribute('aria-busy'));
}

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

// ---- signing in ----------------------------------------------------------------------------------------------------

$('mGoogle').addEventListener('click', async () => {
  say('Opening Google…');
  try {
    const was = auth.currentUser?.uid;
    const { user } = await signInWithPopup(auth, new GoogleAuthProvider());
    if (was === user.uid) await signedIn(user); // the same account as before: Firebase does not announce that
  } catch (err) {
    say(explain(err), true);
  }
});

async function sendLink(email) {
  await sendSignInLinkToEmail(auth, email, { url: `${M.home}${invited() ? '?invited=1' : ''}`, handleCodeInApp: true });
  localStorage.setItem(EMAIL_KEY, email);
  $('mSentTo').textContent = email;
  show('mLinkSent');
}

$('mEmailForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = clean($('mEmail').value, 200).toLowerCase();
  if (!validEmail(email)) { say('Please enter your email address.', true); $('mEmail').focus(); return; }
  const button = e.target.querySelector('button');
  button.disabled = true;
  say('Sending your link…');
  try { await working(sendLink(email)); } catch (err) { say(explain(err), true); }
  button.disabled = false;
});

$('mOtherEmail').addEventListener('click', () => { localStorage.removeItem(EMAIL_KEY); show('mSignedOut'); $('mEmail').focus(); });

async function finishLink(email) {
  const button = $('mConfirmEmail').querySelector('button[type="submit"]');
  if (button.disabled) return; // the link works once, so a second tap would spoil the first
  button.disabled = true;
  say('Signing you in…');
  try {
    await working(signInWithEmailLink(auth, email, location.href));
    localStorage.removeItem(EMAIL_KEY);
    history.replaceState(null, '', location.pathname); // the link works once; keep it out of the address bar and history
    handlingLink = false;
    if (auth.currentUser) await signedIn(auth.currentUser);
  } catch (err) {
    if (/invalid-email|network-request-failed|too-many-requests/.test(String(err?.code))) { // the link is still good: they can try again
      show('mConfirmEmail');
      $('mConfirm').value = $('mConfirm').value || email;
      say(String(err.code).includes('invalid-email') ? 'That is not the email address the link was sent to. Please check it and try again.' : explain(err), true);
    } else {
      history.replaceState(null, '', location.pathname);
      handlingLink = false;
      if (auth.currentUser) await signedIn(auth.currentUser); // an old link, opened by somebody already signed in
      else { show('mSignedOut'); say(explain(err), true); }
    }
  }
  button.disabled = false;
}

$('mConfirmEmail').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = clean($('mConfirm').value, 200).toLowerCase();
  if (!validEmail(email)) { say('Please enter the email address the link was sent to.', true); return; }
  finishLink(email);
});

$('mSignOut').addEventListener('click', () => working(signOut(auth)));
$('mRetrySignOut').addEventListener('click', () => signOut(auth));
$('mSwitch').addEventListener('click', () => signOut(auth));
$('mRetryAgain').addEventListener('click', () => { if (auth.currentUser) working(signedIn(auth.currentUser)); });
$('mConfirmBack').addEventListener('click', () => { location.replace(`${location.pathname}${new URLSearchParams(location.search).has('invited') ? '?invited=1' : ''}`); }); // without the link

// ---- profile -------------------------------------------------------------------------------------------------------

function fillProfileForm(user) {
  const f = $('mProfile');
  const p = profile || {};
  $('mProfileTitle').textContent = profile ? 'Edit your profile' : invited() ? 'Your name and country' : 'Welcome. Tell us about yourself';
  $('mWho').textContent = user.email || '';
  // Kept as one name ("first last"); shown as two boxes, split at the last space, because both are required.
  const whole = String(p.name || user.displayName || '').trim().replace(/\s+/g, ' ');
  const cut = whole.lastIndexOf(' ');
  f.elements.firstName.value = cut > 0 ? whole.slice(0, cut) : whole;
  f.elements.lastName.value = cut > 0 ? whole.slice(cut + 1) : '';
  f.elements.country.value = p.country || '';
  f.elements.church.value = p.church || '';
  f.elements.role.value = p.role || f.elements.role.options[0].value;
  f.elements.phone.value = p.phone || '';
  for (const box of f.querySelectorAll('input[name="teams"]')) box.checked = (p.teams || []).includes(box.value);
  $('mAgreeRow').hidden = !!profile; // agreed once, when the profile was first saved
  $('mAgree').checked = !!profile;
  $('mCancel').hidden = !profile;
  $('mSwitch').hidden = !!profile; // the wrong account, chosen by mistake
  $('mSave').textContent = profile ? 'Save changes' : invited() ? 'Next' : 'Save my profile';
}

$('mProfile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) return;
  const f = e.target;
  const first = clean(f.elements.firstName.value, 50);
  const last = clean(f.elements.lastName.value, 29);
  const name = `${first} ${last}`.trim();
  const country = clean(f.elements.country.value, 60);
  const church = clean(f.elements.church.value, 120);
  const phone = clean(f.elements.phone.value, 24);
  const teams = [...f.querySelectorAll('input[name="teams"]:checked')].map((b) => b.value);
  if (!/\p{L}/u.test(first)) { say('Please enter your first name.', true); f.elements.firstName.focus(); return; }
  if (!/\p{L}/u.test(last)) { say('Please enter your last name.', true); f.elements.lastName.focus(); return; }
  if (country.length < 2) { say('Please enter your country.', true); f.elements.country.focus(); return; }
  if (phone && !/^\+?[0-9 ()-]{6,23}$/.test(phone)) { say('Please check the phone number: digits only, starting with + and your country code.', true); f.elements.phone.focus(); return; }
  if (!$('mAgree').checked) { say('Please tick the box to agree to the privacy notice.', true); $('mAgree').focus(); return; }
  const data = {
    name, country, role: f.elements.role.value, teams, email: user.email, agreed: true,
    createdAt: profile?.createdAt || serverTimestamp(), updatedAt: serverTimestamp(),
  };
  if (church) data.church = church;
  if (phone) data.phone = phone;
  $('mSave').disabled = true;
  say('Saving…');
  try {
    const ref = doc(db, 'members', user.uid);
    await working(setDoc(ref, data));
    profile = (await getDoc(ref)).data();
    await showHome(user, 'Saved.');
  } catch (err) {
    say(explain(err), true);
  }
  $('mSave').disabled = false;
});

$('mEdit').addEventListener('click', () => { fillProfileForm(auth.currentUser); show('mProfile'); });
$('mCancel').addEventListener('click', () => show('mHome'));

// ---- members' home -------------------------------------------------------------------------------------------------

function el(tag, text, attrs = {}) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function renderFacts() {
  const facts = $('mFacts');
  facts.replaceChildren();
  const rows = [
    ['Name', profile.name], ['Email', profile.email], ['Country', profile.country], ['Church', profile.church],
    ['I am a', profile.role], ['Teams', (profile.teams || []).map((t) => TEAM_LABELS[t] || t).join(', ')], ['Phone', profile.phone],
  ];
  for (const [k, v] of rows) if (v) facts.append(el('dt', k), el('dd', v));
}

function renderGroups() {
  const list = $('mGroups');
  list.replaceChildren();
  for (const g of groups) {
    if (!/^https:\/\//.test(g.url || '')) continue;
    const li = el('li');
    li.append(el('a', g.label, { href: g.url, target: '_blank', rel: 'noopener noreferrer', class: 'members__group' }));
    if (g.note) li.append(el('span', g.note, { class: 'members__small' }));
    if (isAdmin) {
      li.append(el('span', g.audience === 'all' ? 'Every member sees this' : `Only approved: ${TEAM_LABELS[g.audience] || g.audience}`, { class: 'members__small members__audience' }));
      const tools = el('span', null, { class: 'members__tools' });
      const edit = el('button', 'Edit', { type: 'button', class: 'members__link' });
      edit.addEventListener('click', () => {
        const f = $('mGroupForm');
        f.elements.id.value = g.id; f.elements.label.value = g.label; f.elements.url.value = g.url;
        if (f.elements.audience.tagName === 'SELECT') f.elements.audience.value = g.audience; f.elements.note.value = g.note || ''; f.elements.order.value = g.order;
        f.elements.label.focus();
      });
      const remove = el('button', 'Remove', { type: 'button', class: 'members__link' });
      remove.addEventListener('click', async () => {
        if (!confirm(`Remove "${g.label}" from the list members see?`)) return;
        try { await deleteDoc(doc(db, 'groups', g.id)); await loadGroups(); say('Removed.'); } catch (err) { say(explain(err), true); }
      });
      tools.append(edit, remove);
      li.append(tools);
    }
    list.append(li);
  }
  $('mNoGroups').hidden = list.children.length > 0;
}

/** Tell a member where their requests for approval-only teams stand. */
function renderWaiting() {
  const list = $('mWaiting');
  list.replaceChildren();
  if (isAdmin) return; // administrators see every link
  for (const t of (profile.teams || []).filter((k) => NEEDS_APPROVAL.includes(k))) {
    if (approval.teams.includes(t)) continue;
    const label = TEAM_LABELS[t] || t;
    list.append(el('li', approval.declined.includes(t)
      ? `${label}: your request was not approved.${M.contact ? ` If you think this is a mistake, write to ${M.contact}.` : ''}`
      : `${label}: waiting for approval. The link will appear here once an administrator has approved you.`));
  }
}

/** The links this person may see. The access rules refuse a request for more, so ask only for what is allowed. */
async function loadGroups() {
  const all = collection(db, 'groups');
  let docs = [];
  if (isAdmin) docs = (await getDocs(all)).docs;
  else {
    const audiences = ['all', ...approval.teams.filter((t) => NEEDS_APPROVAL.includes(t))];
    const results = await Promise.allSettled(audiences.map((a) => getDocs(query(all, where('audience', '==', a)))));
    if (results[0].status === 'rejected') throw results[0].reason;
    docs = results.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value.docs);
  }
  groups = docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order - b.order) || String(a.label).localeCompare(String(b.label)));
  renderGroups();
}

$('mGroupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const label = clean(f.elements.label.value, 80);
  const url = clean(f.elements.url.value, 300);
  const note = clean(f.elements.note.value, 200);
  const order = Math.min(99, Math.max(1, Math.round(Number(f.elements.order.value) || 1)));
  if (!label) { say('Please give the group a name.', true); return; }
  if (!/^https:\/\/\S+$/.test(url)) { say('The link must start with https://', true); return; }
  const data = { label, url, order, audience: f.elements.audience.value };
  if (note) data.note = note;
  try {
    const ref = f.elements.id.value ? doc(db, 'groups', f.elements.id.value) : doc(collection(db, 'groups'));
    await setDoc(ref, data);
    f.reset(); f.elements.id.value = '';
    await loadGroups();
    say('Link saved.');
  } catch (err) {
    say(explain(err), true);
  }
});
$('mGroupForm').addEventListener('reset', (e) => { e.target.elements.id.value = ''; });

// ---- administrators: who is approved for which team ---------------------------------------------------------------

/** Record an administrator's decision about one member and one team, then redraw the lists. */
async function decide(uid, team, approve) {
  const cur = marks[uid] || { teams: [], declined: [] };
  const next = {
    teams: approve ? [...new Set([...cur.teams, team])] : cur.teams.filter((t) => t !== team),
    declined: approve ? cur.declined.filter((t) => t !== team) : [...new Set([...cur.declined, team])],
  };
  try {
    await setDoc(doc(db, 'approvals', uid), { ...next, updatedAt: serverTimestamp() });
    marks[uid] = next;
    renderPeople();
    say(approve ? 'Approved. They will see the link the next time they open this page.' : 'Done. They no longer see that link.');
  } catch (err) {
    say(explain(err), true);
  }
}

function personRow(p, team, buttons) {
  const li = el('li');
  li.append(el('strong', p ? p.name : 'A member who has deleted their profile'));
  if (p) li.append(el('span', [p.email, p.country, p.church, p.role].filter(Boolean).join(' · '), { class: 'members__small' }));
  li.append(el('span', TEAM_LABELS[team] || team, { class: 'members__team' }));
  const tools = el('span', null, { class: 'members__tools' });
  for (const [text, approve] of buttons) {
    const b = el('button', text, { type: 'button', class: 'members__link' });
    b.addEventListener('click', () => decide(p ? p.uid : li.dataset.uid, team, approve));
    tools.append(b);
  }
  li.append(tools);
  return li;
}

function renderPeople() {
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  $('mCount').textContent = `${people.length} ${people.length === 1 ? 'member has' : 'members have'} a profile.`;
  const requests = $('mRequests'); const approved = $('mApproved');
  if (!requests || !approved) return; // the approval step is switched off for this site
  requests.replaceChildren(); approved.replaceChildren();
  for (const p of [...people].sort(byName)) {
    if (p.uid === auth.currentUser?.uid) continue; // an administrator already sees every link
    const m = marks[p.uid] || { teams: [], declined: [] };
    for (const t of (p.teams || []).filter((k) => NEEDS_APPROVAL.includes(k))) {
      if (!m.teams.includes(t) && !m.declined.includes(t)) requests.append(personRow(p, t, [['Approve', true], ['Decline', false]]));
    }
  }
  const known = Object.fromEntries(people.map((p) => [p.uid, p]));
  for (const [uid, m] of Object.entries(marks).sort((a, b) => byName(known[a[0]] || { name: '' }, known[b[0]] || { name: '' }))) {
    for (const t of m.teams) {
      const row = personRow(known[uid], t, [['Remove approval', false]]);
      row.dataset.uid = uid;
      approved.append(row);
    }
  }
  $('mNoRequests').hidden = requests.children.length > 0;
  $('mNoApproved').hidden = approved.children.length > 0;
}

async function loadPeople() {
  const [members, approvals] = await Promise.all([getDocs(collection(db, 'members')), getDocs(collection(db, 'approvals'))]);
  people = members.docs.map((d) => ({ uid: d.id, ...d.data() }));
  marks = Object.fromEntries(approvals.docs.map((d) => [d.id, { teams: d.data().teams || [], declined: d.data().declined || [] }]));
  renderPeople();
}

async function showHome(user, message = '') {
  $('mWelcome').textContent = `Welcome, ${profile.name.split(' ')[0]}`;
  const words = profile.name.trim().split(/\s+/);
  $('mInitials').textContent = [words[0], words.length > 1 ? words[words.length - 1] : ''].map((w) => [...w][0] || '').join('').toUpperCase();
  $('mHeroLine').textContent = [['Other', 'Member'].includes(profile.role) ? '' : profile.role, profile.church].filter(Boolean).join(' · ');
  renderFacts();
  $('mMyTime')?.setAttribute('hidden', ''); // never the last person's
  show('mHome', message);
  try {
    isAdmin = (await getDoc(doc(db, 'admins', String(user.email).toLowerCase()))).exists();
  } catch { isAdmin = false; }
  if (isAdmin) window.dispatchEvent(new Event('ga-admin')); // their page is never put away for an invitation
  approval = { teams: [], declined: [] };
  try {
    const mine = await getDoc(doc(db, 'approvals', user.uid));
    if (mine.exists()) approval = { teams: mine.data().teams || [], declined: mine.data().declined || [] };
  } catch { /* no decision recorded yet */ }
  $('mAdmin').hidden = !isAdmin;
  try {
    await loadGroups();
    renderWaiting();
    if (isAdmin) await loadPeople();
  } catch (err) { say(explain(err), true); }
  if (ROOM) {
    $('mAttendance').hidden = !isAdmin;
    if (isAdmin) window.dispatchEvent(new Event('ga-room-admin'));
    if (ROOM.preview) $('mRoom').hidden = !isAdmin; // being tried out: administrators only
    seen = null;
    const [, times] = await Promise.all([
      !ROOM.preview || isAdmin ? loadRoom(user) : null,
      startAltar({ ask: askBridge, say, user, admin: isAdmin, people: () => people, record: () => record(user) }).catch((err) => console.error('The prayer altar could not be shown', err)), // never in the way of the rest
    ]);
    // Somebody confirmed on a watch needs the room, even while it is being tried out.
    if (ROOM.preview && !isAdmin && times?.serving) { $('mPreview').hidden = true; $('mRoom').hidden = false; times.redraw?.(); await loadRoom(user); }
  }
}

// ---- the Prayer Room -----------------------------------------------------------------------------------------------
// The room is on Zoom. A small bridge of ours (bridge/worker.js) gives each member their own joining link and records
// who comes and goes; this page only asks it for the link and shows what it has recorded.

const ROOM = M.room || null;
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function span(seconds) {
  const m = Math.round(Number(seconds || 0) / 60);
  if (m < 1) return 'under a minute';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim();
}
const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
const stayed = (a, now = Date.now()) => (a.open ? Math.max(0, (now - Date.parse(a.joinAt)) / 1000) : Number(a.seconds || 0));
const rows = (snap) => snap.docs.map((d) => {
  const a = d.data();
  return { ...a, joinAt: a.joinAt?.toDate?.().toISOString() || '', leaveAt: a.leaveAt?.toDate?.().toISOString() || '' };
}).filter((a) => a.joinAt);

const askBridge = (path, body) => working(ask(path, body));
async function ask(path, body) {
  const stop = new AbortController(); const timer = setTimeout(() => stop.abort(), 25e3); // on a weak line, say so instead of waiting for ever
  let res;
  try {
    const token = await auth.currentUser.getIdToken();
    res = await fetch(`${ROOM.bridge}${path}`, { method: 'POST', signal: stop.signal, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw Object.assign(new Error('We could not reach the Prayer Room. Please check your internet connection and try again.'), { code: 'offline' }); } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message || 'The Prayer Room did not answer. Please try again in a minute.'), { code: data.error });
  return data;
}

let seen = null;
/** This member's own visits to the Prayer Room in the last thirty days, asked for once. */
function record(user) {
  // "One of these thirty days" is the most one question may hold, and it needs no index of our own.
  const days = Array.from({ length: 30 }, (_, i) => utcDay(new Date(Date.now() - i * 864e5)));
  seen = seen || getDocs(query(collection(db, 'attendance'), where('uid', '==', user.uid), where('day', 'in', days))).then(rows);
  return seen;
}

async function loadRoom(user) {
  try {
    const snap = await getDoc(doc(db, 'room', 'state'));
    const s = snap.exists() ? snap.data() : {};
    const n = Number(s.count || 0);
    $('mRoomState').textContent = s.open && n > 0 ? `Open now: ${n} ${n === 1 ? 'person is' : 'people are'} praying.` : 'Nobody is in the room at the moment. It opens as soon as someone comes in.';
    $('mRoomState').classList.toggle('is-open', Boolean(s.open && n > 0));
  } catch { $('mRoomState').textContent = ''; }
  try {
    const days = Array.from({ length: 7 }, (_, i) => utcDay(new Date(Date.now() - i * 864e5)));
    const mine = (await record(user)).filter((a) => days.includes(a.day));
    if (!mine.length) return;
    const total = mine.reduce((sum, a) => sum + stayed(a), 0);
    const today = mine.filter((a) => a.day === days[0]).reduce((sum, a) => sum + stayed(a), 0);
    $('mMyTime').textContent = `Your time in the Prayer Room: ${today ? `${span(today)} today, ` : ''}${span(total)} in the last seven days.`;
    $('mMyTime').hidden = false;
  } catch { /* the room still works without this line */ }
}

if (ROOM) {
  $('mJoin').addEventListener('click', async () => {
    const button = $('mJoin');
    button.disabled = true;
    button.textContent = 'Opening the Prayer Room…';
    try {
      const answer = await askBridge('/join');
      if (answer.url) { location.assign(answer.url); return; } // the same tab, so no browser blocks it as a pop-up
      if (answer.host) $('mJoinNote').textContent = 'You are the host of the Prayer Room on Zoom, so there is no personal link for you: open Zoom, find “GAIN Prayer Room” under Meetings and press Start.';
    } catch (err) {
      $('mJoinNote').textContent = err.message;
      $('mJoinNote').classList.add('is-bad');
      say(err.message, true); // the button at the top of the page may be the one they pressed
    }
    button.disabled = false;
    button.textContent = 'Join the Prayer Room';
  });
  // Coming back from Zoom with the Back button restores the page as it was left, with the button still busy.
  window.addEventListener('pageshow', () => { $('mJoin').disabled = false; $('mJoin').textContent = 'Join the Prayer Room'; });

  const showDay = async () => {
    const day = $('mAttDay').value || utcDay();
    $('mAttSummary').textContent = 'Loading…';
    try {
      const list = rows(await getDocs(query(collection(db, 'attendance'), where('day', '==', day)))).sort((a, b) => a.joinAt.localeCompare(b.joinAt));
      const body = $('mAttRows');
      body.textContent = '';
      for (const a of list) {
        const tr = document.createElement('tr');
        tr.append(el('td', a.guest ? `${a.name} (guest)` : a.name), el('td', clock(a.joinAt)), el('td', a.open ? 'In the room now' : a.lost || !a.leaveAt ? 'not recorded' : clock(a.leaveAt)), el('td', a.lost ? 'not recorded' : span(stayed(a))));
        body.append(tr);
      }
      $('mAttTable').hidden = !list.length;
      const people = new Set(list.map((a) => a.uid || `guest:${a.name}`)).size;
      const inNow = list.filter((a) => a.open).length;
      const total = list.reduce((sum, a) => sum + (a.lost ? 0 : stayed(a)), 0);
      $('mAttSummary').textContent = list.length ? `${people} ${people === 1 ? 'person' : 'people'}, ${list.length} ${list.length === 1 ? 'visit' : 'visits'}, ${span(total)} of prayer in all${inNow ? `; ${inNow} in the room now` : ''}.` : 'Nobody is recorded for this day.';
    } catch (err) { $('mAttSummary').textContent = explain(err); }
  };
  $('mAttLoad').addEventListener('click', showDay);
  $('mAttDay').addEventListener('change', showDay);
  window.addEventListener('ga-room-admin', () => { $('mAttendance').hidden = false; $('mAttDay').value = utcDay(); showDay(); });
}

$('mDelete').addEventListener('click', async () => {
  const user = auth.currentUser;
  if (!user) return;
  if (!confirm('Delete your account and your profile? This cannot be undone.')) return;
  // The sign-in service only deletes an account shortly after a sign-in. Check first, so the profile is never
  // removed while the account stays behind.
  const last = Date.parse(user.metadata?.lastSignInTime || '') || 0;
  if (Date.now() - last > 4 * 60 * 1000) {
    after = { text: 'For your safety, please sign in again, then press the delete button once more.', bad: true };
    await signOut(auth);
    return;
  }
  say('Deleting…');
  try {
    if (ROOM) {
      // First the Prayer Room record and the Zoom registration, while the bridge can still tell who is asking.
      try { await askBridge('/forget'); } catch {
        say(`We could not remove all of your Prayer Room record just now, so your account is still here. Please try again in a minute${M.contact ? `, or write to ${M.contact}` : ''}.`, true);
        return;
      }
    }
    await deleteDoc(doc(db, 'approvals', user.uid));
    await deleteDoc(doc(db, 'members', user.uid));
    after = { text: 'Your account and profile have been deleted.', bad: false };
    await deleteUser(user);
  } catch (err) {
    after = null;
    say(explain(err), true);
  }
});

// ---- start ---------------------------------------------------------------------------------------------------------

async function signedIn(user) {
  if (!user.emailVerified) {
    after = { text: 'Please sign in with Google or with the link we email you.', bad: true };
    await signOut(auth);
    return;
  }
  say('Loading your profile…');
  try {
    const snap = await getDoc(doc(db, 'members', user.uid));
    profile = snap.exists() ? snap.data() : null;
  } catch (err) {
    show('mRetry');
    say(explain(err), true);
    return;
  }
  if (profile) await showHome(user);
  else { fillProfileForm(user); show('mProfile'); }
}

if (isSignInWithEmailLink(auth, location.href)) {
  handlingLink = true;
  const email = localStorage.getItem(EMAIL_KEY);
  if (email) finishLink(email);
  else show('mConfirmEmail');
}

onAuthStateChanged(auth, (user) => {
  if (handlingLink) return; // finishLink shows the right panel when it is done
  if (user) { signedIn(user); return; }
  profile = null; isAdmin = false;
  show('mSignedOut');
  if (after) say(after.text, after.bad);
  after = null;
});
