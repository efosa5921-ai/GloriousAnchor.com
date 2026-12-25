/* Members' area: sign in, profile, members' home. Talks to the owner's Firebase project straight from the browser;
   firestore.rules decides what each signed-in person may read and write. Page markup: scripts/lib/members.js. */
import { initializeApp } from './vendor/firebase-app.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, sendSignInLinkToEmail,
  isSignInWithEmailLink, signInWithEmailLink, signOut, deleteUser,
} from './vendor/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, deleteDoc, collection, getDocs, query, orderBy, serverTimestamp,
} from './vendor/firebase-firestore-lite.js';

const M = window.MEMBERS || {};
const $ = (id) => document.getElementById(id);
const EMAIL_KEY = 'ga-signin-email';
const TEAM_LABELS = Object.fromEntries([...document.querySelectorAll('#mProfile input[name="teams"]')].map((i) => [i.value, i.parentElement.textContent.trim()]));
const PANELS = ['mSignedOut', 'mLinkSent', 'mConfirmEmail', 'mProfile', 'mHome'];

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
let handlingLink = false;
let after = null; // what to tell the visitor once they are signed out: { text, bad }

function show(id, message = '') {
  for (const p of PANELS) $(p).hidden = p !== id;
  say(message);
  // A panel that has just appeared starts at its heading, not wherever the last one was scrolled to.
  if (id) window.scrollTo(0, 0);
}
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

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

// ---- signing in ----------------------------------------------------------------------------------------------------

$('mGoogle').addEventListener('click', async () => {
  say('Opening Google…');
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (err) {
    say(explain(err), true);
  }
});

async function sendLink(email) {
  await sendSignInLinkToEmail(auth, email, { url: M.home, handleCodeInApp: true });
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
  try { await sendLink(email); } catch (err) { say(explain(err), true); }
  button.disabled = false;
});

$('mOtherEmail').addEventListener('click', () => { localStorage.removeItem(EMAIL_KEY); show('mSignedOut'); $('mEmail').focus(); });

async function finishLink(email) {
  say('Signing you in…');
  try {
    await signInWithEmailLink(auth, email, location.href);
    localStorage.removeItem(EMAIL_KEY);
    history.replaceState(null, '', location.pathname); // the link works once; keep it out of the address bar and history
    handlingLink = false;
    if (auth.currentUser) await signedIn(auth.currentUser);
  } catch (err) {
    history.replaceState(null, '', location.pathname);
    handlingLink = false;
    show('mSignedOut');
    say(explain(err), true);
  }
}

$('mConfirmEmail').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = clean($('mConfirm').value, 200).toLowerCase();
  if (!validEmail(email)) { say('Please enter the email address the link was sent to.', true); return; }
  finishLink(email);
});

$('mSignOut').addEventListener('click', () => signOut(auth));

// ---- profile -------------------------------------------------------------------------------------------------------

function fillProfileForm(user) {
  const f = $('mProfile');
  const p = profile || {};
  $('mProfileTitle').textContent = profile ? 'Edit your profile' : 'Welcome. Tell us about yourself';
  $('mWho').textContent = user.email || '';
  f.elements.name.value = p.name || user.displayName || '';
  f.elements.country.value = p.country || '';
  f.elements.church.value = p.church || '';
  f.elements.role.value = p.role || f.elements.role.options[0].value;
  f.elements.phone.value = p.phone || '';
  for (const box of f.querySelectorAll('input[name="teams"]')) box.checked = (p.teams || []).includes(box.value);
  $('mAgreeRow').hidden = !!profile; // agreed once, when the profile was first saved
  $('mAgree').checked = !!profile;
  $('mCancel').hidden = !profile;
  $('mSave').textContent = profile ? 'Save changes' : 'Save my profile';
}

$('mProfile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) return;
  const f = e.target;
  const name = clean(f.elements.name.value, 80);
  const country = clean(f.elements.country.value, 60);
  const church = clean(f.elements.church.value, 120);
  const phone = clean(f.elements.phone.value, 24);
  const teams = [...f.querySelectorAll('input[name="teams"]:checked')].map((b) => b.value);
  if (name.length < 2) { say('Please enter your full name.', true); f.elements.name.focus(); return; }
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
    await setDoc(ref, data);
    profile = (await getDoc(ref)).data();
    await showHome(user);
    say('Saved.');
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
    ['Name', profile.name], ['Email', profile.email], ['Country', profile.country], ['Church or ministry', profile.church],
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
      const tools = el('span', null, { class: 'members__tools' });
      const edit = el('button', 'Edit', { type: 'button', class: 'members__link' });
      edit.addEventListener('click', () => {
        const f = $('mGroupForm');
        f.elements.id.value = g.id; f.elements.label.value = g.label; f.elements.url.value = g.url;
        f.elements.note.value = g.note || ''; f.elements.order.value = g.order;
        f.elements.label.focus();
      });
      const remove = el('button', 'Remove', { type: 'button', class: 'members__link' });
      remove.addEventListener('click', async () => {
        if (!confirm(`Remove "${g.label}" from the list every member sees?`)) return;
        try { await deleteDoc(doc(db, 'groups', g.id)); await loadGroups(); say('Removed.'); } catch (err) { say(explain(err), true); }
      });
      tools.append(edit, remove);
      li.append(tools);
    }
    list.append(li);
  }
  $('mNoGroups').hidden = list.children.length > 0;
}

async function loadGroups() {
  const snap = await getDocs(query(collection(db, 'groups'), orderBy('order')));
  groups = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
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
  const data = { label, url, order };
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

async function showHome(user) {
  $('mWelcome').textContent = `Welcome, ${profile.name.split(' ')[0]}`;
  renderFacts();
  show('mHome');
  try {
    isAdmin = (await getDoc(doc(db, 'admins', user.uid))).exists();
  } catch { isAdmin = false; }
  $('mAdmin').hidden = !isAdmin;
  try { await loadGroups(); } catch (err) { say(explain(err), true); }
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
    show('mSignedOut');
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
