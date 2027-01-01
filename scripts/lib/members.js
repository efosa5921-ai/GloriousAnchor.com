/**
 * The members' area: sign in (Google, or a link sent by email), a short profile, and a members' home with the links
 * to the GAIN groups. Accounts and profiles live in the owner's Firebase project; the browser talks to it directly
 * (src/members/members.js), so the site stays static. Who may read and write what is decided by firestore.rules.
 *
 * Nothing here is built until feeds.json has a site.firebase block (the web app's config from the Firebase console).
 * That config is not a secret: it only says which project the page talks to.
 */

import { altarInvite, altarTabs, altarHome, altarNoticeForm, altarSections, altarPrivacy } from './altar.js';
import { privacyForVisitors } from './outreach.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const base = (site) => String(site.url || '').replace(/\/+$/, '');

/**
 * The teams a member can say they belong to: [key, label, needs approval]. The keys are what firestore.rules accepts.
 * A group link can be shown to every member, or only to people an administrator has approved for one of the teams
 * marked true here.
 */
export const TEAMS = [
  ['prayer', 'Prayer warriors', false],
  ['pastors', 'Pastors and heads of ministry', true],
  ['beautiful-feet', 'Beautiful Feet (evangelism)', false],
  ['media', 'Media team', true],
];
export const APPROVAL_TEAMS = TEAMS.filter((t) => t[2]).map((t) => t[0]);
export const ROLES = ['Member', 'Pastor', 'Head of ministry', 'Minister or worker', 'Other'];

/** The Firebase web config from feeds.json, or null when it is missing or incomplete. */
export function firebaseConfig(site) {
  const c = site?.firebase;
  if (!c || typeof c !== 'object') return null;
  const need = ['apiKey', 'authDomain', 'projectId', 'appId'];
  if (!need.every((k) => typeof c[k] === 'string' && c[k].trim())) return null;
  const out = {};
  for (const k of [...need, 'storageBucket', 'messagingSenderId', 'measurementId']) if (typeof c[k] === 'string' && c[k].trim()) out[k] = c[k].trim();
  return out;
}

/** True when the members' area is open, so pages may link to it. */
export const membersOpen = (site) => Boolean(firebaseConfig(site)) && site?.membersOpen === true;

/** JSON that is safe inside a <script> element. */
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

function head(site, { title, description, path, robots, image = 'social.jpg' }) {
  const b = base(site);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">${robots ? `\n  <meta name="robots" content="${esc(robots)}">` : ''}
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0b1f3a">
  <link rel="canonical" href="${esc(b)}/${path}/">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(b)}/assets/${esc(image)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:url" content="${esc(b)}/${path}/">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../assets/anchor.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../styles.css">
</head>`;
}

function masthead(site, links) {
  return `  <header class="masthead"><div class="wrap masthead__row">
    <a class="brand" href="../" aria-label="${esc(site.name)} home"><svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><use href="../assets/anchor.svg#anchor"/></svg><span class="brand__name">${esc(site.name)}</span></a>
    <nav class="masthead__tools article-nav">${links}</nav>
  </div></header>`;
}

const footer = (site) => `  <footer class="footer">
    <div class="wrap footer__row">
      <div><p class="footer__verse">${esc(site.verse || '')}</p><p><strong>${esc(site.name)}</strong> · <a href="../">Headlines</a> · <a href="../about/">About us</a> · <a href="../pray/">Prayer times</a> · <a href="../members/">Members</a> · <a href="../privacy/">Privacy</a></p></div>
    </div>
  </footer>`;

/** The address of the Prayer Room bridge (bridge/worker.js), or '' while the room is not switched on. */
export function prayerRoomBridge(site) {
  const url = String(site?.prayerRoom?.bridge || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(url) || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) ? url : '';
}

/** The members' page. `emulator` ({ auth, firestore } as host:port) is for local tests only. */
export function renderMembersPage(site, { emulator = null } = {}) {
  const config = firebaseConfig(site);
  if (!config) return null;
  const network = site.network || site.name;
  const short = (network.match(/\(([^)]+)\)/) || [])[1] || site.name;
  const title = `Members' area — ${short}`;
  const description = `Sign in to the ${short} members' area: your profile and the links to our prayer and ministry groups.`;
  // The approval step is used only when some links are kept for approved people. With site.membersApproval false
  // every link is for every member, so the page says nothing about approval and administrators see no requests.
  const gated = site.membersApproval !== false;
  // The Zoom Prayer Room appears once the bridge that hands out personal links has an address (site.prayerRoom.bridge).
  const room = prayerRoomBridge(site);
  // With site.prayerRoom.preview true the room is shown to administrators only, so it can be tried before members see it.
  const preview = Boolean(room) && site.prayerRoom.preview === true;
  const teams = TEAMS.map(([k, label, approval]) => `<label class="members__check"><input type="checkbox" name="teams" value="${esc(k)}"> <span>${esc(label)}${approval && gated ? ' <span class="members__opt">(an administrator approves this)</span>' : ''}</span></label>`).join('\n          ');
  const audiences = ['<option value="all">Every member</option>', ...TEAMS.filter((t) => t[2]).map(([k, label]) => `<option value="${esc(k)}">Only approved: ${esc(label)}</option>`)].join('');
  const roles = ROLES.map((r) => `<option>${esc(r)}</option>`).join('');
  return `${head(site, { title, description, path: 'members', robots: 'noindex', image: 'social-members.jpg' })}
<body class="article-page about-page members-page">
${masthead(site, '<a href="../pray/">Prayer times</a>')}
  <main class="wrap about">
    <section class="members" id="members">
      <p class="digest__kicker">${esc(short)} members</p>
      <h1 class="members__h1">Members' area</h1>
      <p class="members__status" id="mStatus" role="status" aria-live="polite">Loading…</p>
${room ? altarInvite() : ''}      <noscript><p class="members__status">The members' area needs JavaScript switched on in your browser.</p></noscript>

      <div class="members__card members__signin" id="mSignedOut" hidden>
        <h2>Sign in</h2>
        <p>For members of ${esc(network)}. New here? Signing in for the first time creates your account.</p>
        <button class="btn members__google" id="mGoogle" type="button"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.77 24c0-1.6.28-3.14.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Continue with Google</span></button>
        <p class="members__or">or</p>
        <form id="mEmailForm" novalidate>
          <label for="mEmail">Your email address</label>
          <input id="mEmail" name="email" type="email" autocomplete="email" inputmode="email" required placeholder="you@example.com">
          <button class="btn btn--ghost" type="submit">Email me a sign-in link</button>
        </form>
        <p class="members__small">No password to remember. We only use your details as our <a href="../privacy/">privacy notice</a> says.</p>
      </div>

      <div class="members__card" id="mLinkSent" hidden>
        <h2>Check your email</h2>
        <p>We sent a sign-in link to <strong id="mSentTo"></strong>. Open it on this device to finish signing in. It can take a minute, and may land in your spam folder.</p>
        <button class="btn btn--ghost" id="mOtherEmail" type="button">Use a different email</button>
      </div>

      <form class="members__card" id="mConfirmEmail" hidden novalidate>
        <h2>Confirm your email</h2>
        <p>You opened the sign-in link on a different device or browser. Type the email address it was sent to.</p>
        <label for="mConfirm">Your email address</label>
        <input id="mConfirm" name="email" type="email" autocomplete="email" inputmode="email" required>
        <button class="btn" type="submit">Finish signing in</button>
        <button class="btn btn--ghost" type="button" id="mConfirmBack">Sign in another way</button>
      </form>

      <div class="members__card" id="mRetry" hidden>
        <h2>Your page did not load</h2>
        <p>You are signed in, but we could not fetch your profile. Please check your internet connection.</p>
        <button class="btn" type="button" id="mRetryAgain">Try again</button>
        <button class="btn btn--ghost" type="button" id="mRetrySignOut">Sign out</button>
      </div>

      <form class="members__card" id="mProfile" hidden novalidate>
        <h2 id="mProfileTitle">Your profile</h2>
        <p class="members__small">Signed in as <strong id="mWho"></strong></p>
        <label for="mFirst">First name</label>
        <input id="mFirst" name="firstName" type="text" autocomplete="given-name" maxlength="50" required>
        <label for="mLast">Last name</label>
        <input id="mLast" name="lastName" type="text" autocomplete="family-name" maxlength="29" required>
        <label for="mCountry">Country</label>
        <input id="mCountry" name="country" type="text" autocomplete="country-name" maxlength="60" required>
        <div class="members__optional">
        <label for="mChurch">Church or ministry <span class="members__opt">(optional)</span></label>
        <input id="mChurch" name="church" type="text" autocomplete="organization" maxlength="120">
        <label for="mRole">I am a</label>
        <select id="mRole" name="role">${roles}</select>
        <fieldset class="members__teams">
          <legend>Teams I belong to or want to join <span class="members__opt">(optional)</span></legend>
          ${teams}
        </fieldset>
        <label for="mPhone">WhatsApp or phone number, with country code <span class="members__opt">(optional)</span></label>
        <input id="mPhone" name="phone" type="tel" autocomplete="tel" maxlength="24" placeholder="+234 800 000 0000">
        </div>
        <label class="members__check" id="mAgreeRow"><input type="checkbox" id="mAgree" name="agree"> <span>I have read the <a href="../privacy/" target="_blank" rel="noopener">privacy notice</a> and agree to ${esc(short)} keeping these details.</span></label>
        <div class="members__actions">
          <button class="btn" type="submit" id="mSave">Save my profile</button>
          <button class="btn btn--ghost" type="button" id="mCancel" hidden>Cancel</button>
          <button class="btn btn--ghost" type="button" id="mSwitch" hidden>Use a different account</button>
        </div>
      </form>

      <div id="mHome" hidden>
        <div class="members__hero">
          <svg class="members__watermark" viewBox="0 0 32 32" aria-hidden="true"><use href="../assets/anchor.svg#anchor"/></svg>
          <span class="members__avatar" id="mInitials" aria-hidden="true"></span>
          <div class="members__hello">
            <p class="members__herokicker">${esc(short)} members' area</p>
            <h2 id="mWelcome">Welcome</h2>
            <p class="members__heroline" id="mHeroLine"></p>
          </div>
          <a class="btn members__herobtn" href="../pray/">Prayer times in your time zone</a>
        </div>
${room ? `${altarTabs()}        <div id="tHome">
${altarHome()}        <div class="members__card members__room" id="mRoom"${preview ? ' hidden' : ''}>
          <h2>The Prayer Room</h2>${preview ? `
          <p class="members__small members__preview" id="mPreview">Being tried out: only administrators see this card until the room is opened to every member.</p>` : ''}
          <p class="members__roomstate" id="mRoomState" role="status" aria-live="polite"></p>
          <p><button class="btn members__join" type="button" id="mJoin">Join the Prayer Room</button></p>
          <p class="members__small" id="mJoinNote">Opens in Zoom with your name already filled in. Always come in from this button: your link is switched on for a few minutes when you press it and off again once you are in, so a saved or forwarded link will not open the room. Zoom receives your name and email address, and we keep a record of when you come in and leave: see the <a href="../privacy/#prayer-room">privacy notice</a>.</p>
          <p class="members__small" id="mMyTime" hidden></p>
          <div id="mKey" hidden>
            <h3>You are leading this watch</h3>
            <p>To mute people in the room, become its host on Zoom with the host key.</p>
            <p><button class="btn btn--ghost" type="button" id="mKeyShow">Show the host key</button></p>
            <div id="mKeyBox" hidden>
              <p>Host key: <strong id="mKeyText"></strong></p>
              <ol>
                <li>Join the Prayer Room in the Zoom app, not in a web browser.</li>
                <li>Open <strong>Participants</strong> (on a phone, look under <strong>More</strong>), choose <strong>Claim Host</strong> and type the key. It is offered only while no host is in the room.</li>
                <li>You can now mute anyone. To let someone speak, ask them to unmute: they accept on their own screen.</li>
                <li>When you finish, press <strong>Leave</strong>, never <strong>End</strong>, which closes the room for everyone. If Zoom asks you to choose a new host, choose the next leader.</li>
              </ol>
              <p class="members__small">Please keep this key to yourself. It is shown only to the leader, during their own watch.</p>
            </div>
            <p class="members__small" id="mKeyNote" role="status" aria-live="polite"></p>
          </div>
        </div>
` : ''}        <div class="members__card">
          <h2>Our groups</h2>
          <p class="members__small">For members only. Please do not pass these links on.</p>
          <ul class="members__groups" id="mGroups"></ul>
          <p class="members__small" id="mNoGroups" hidden>The group links will appear here soon.</p>
          <ul class="members__waiting" id="mWaiting"></ul>
        </div>
        <div class="members__card">
          <h2>Your details</h2>
          <dl class="members__facts" id="mFacts"></dl>
          <div class="members__actions">
            <button class="btn btn--ghost" type="button" id="mEdit">Edit my profile</button>
            <button class="btn members__quiet" type="button" id="mSignOut">Sign out</button>
          </div>
        </div>
        <div class="members__card" id="mAdmin" hidden>
          <h2>For administrators</h2>
          <p class="members__small">Only administrators see this card. <span id="mCount"></span></p>
${gated ? `          <h3>Requests to approve</h3>
          <p class="members__small">These members ticked a team whose links only approved people see. Approve the ones you know.</p>
          <ul class="members__people" id="mRequests"></ul>
          <p class="members__small" id="mNoRequests">No requests are waiting.</p>
          <h3>Approved people</h3>
          <ul class="members__people" id="mApproved"></ul>
          <p class="members__small" id="mNoApproved">Nobody has been approved yet.</p>
` : ''}          <h3>Add or change a group link</h3>
          <form id="mGroupForm" novalidate>
            <input type="hidden" name="id">
            <label for="mGroupLabel">Name of the group</label>
            <input id="mGroupLabel" name="label" type="text" maxlength="80" required>
            <label for="mGroupUrl">Link (starts with https://)</label>
            <input id="mGroupUrl" name="url" type="url" maxlength="300" required placeholder="https://chat.whatsapp.com/…">
${gated ? `            <label for="mGroupAudience">Who sees this link</label>
            <select id="mGroupAudience" name="audience">${audiences}</select>
` : '            <input type="hidden" name="audience" value="all">\n'}            <label for="mGroupNote">A line about who it is for <span class="members__opt">(optional)</span></label>
            <input id="mGroupNote" name="note" type="text" maxlength="200">
            <label for="mGroupOrder">Position in the list (1 is first)</label>
            <input id="mGroupOrder" name="order" type="number" min="1" max="99" value="1" required>
            <div class="members__actions">
              <button class="btn" type="submit">Save this link</button>
              <button class="btn btn--ghost" type="reset">Clear</button>
            </div>
          </form>
        </div>
${room ? `${altarNoticeForm()}        <div class="members__card" id="mAttendance" hidden>
          <h2>Prayer Room attendance</h2>
          <p class="members__small">Only administrators see this. Times are shown in your own time zone; each day runs from midnight to midnight, universal time (UTC).</p>
          <p class="members__attday"><label for="mAttDay">Day</label> <input type="date" id="mAttDay"> <button class="btn btn--ghost" type="button" id="mAttLoad">Show</button></p>
          <p class="members__small" id="mAttSummary"></p>
          <div class="members__tablewrap"><table class="members__table" id="mAttTable" hidden>
            <thead><tr><th scope="col">Name</th><th scope="col">Came in</th><th scope="col">Left</th><th scope="col">Time in room</th></tr></thead>
            <tbody id="mAttRows"></tbody>
          </table></div>
        </div>
` : ''}        <p class="members__small members__danger"><button class="members__link" type="button" id="mDelete">Delete my account and everything you hold about me</button></p>
${room ? `        </div>\n${altarSections()}` : ''}      </div>
    </section>
  </main>
${footer(site)}
  <script>window.MEMBERS=${json({ config, emulator: emulator || undefined, home: `${base(site)}/members/`, room: room ? { bridge: room, preview: preview || undefined } : undefined, contact: site.contactEmail || '', teams: TEAMS.map(([key, label, approval]) => ({ key, label, approval: approval && gated })) })};</script>
  <script type="module" src="members.js"></script>
  <script>setTimeout(function () { var s = document.getElementById('mStatus'); if (s.textContent === 'Loading…') s.textContent = 'This page is taking too long to load. Please check your internet connection, then reload the page.'; }, 20000);</script>
</body>
</html>
`;
}

/** The privacy notice. Built with the members' area, because that is when the site first holds personal details. */
export function renderPrivacyPage(site, { updated = '1 January 2027' } = {}) {
  if (!firebaseConfig(site)) return null;
  const network = site.network || site.name;
  const short = (network.match(/\(([^)]+)\)/) || [])[1] || site.name;
  const title = `Privacy notice — ${site.name}`;
  const description = `What ${site.name} and ${short} keep about visitors and members, why, who can see it, and how to have it deleted.`;
  const mail = site.contactEmail ? `<a href="mailto:${esc(site.contactEmail)}">${esc(site.contactEmail)}</a>` : 'the address on our About page';
  const counts = site.goatcounter ? '<p>We count page visits without cookies and without identifying anyone, so we know which pages are read. We record nothing else about visitors who do not sign in, unless they choose to use one of the features below.</p>' : '<p>We record nothing about visitors who do not sign in, unless they choose to use one of the features below.</p>';
  const newsletter = /^https?:\/\/buttondown\.(?:com|email)\//i.test(String(site.newsletter || ''));
  return `${head(site, { title, description, path: 'privacy' })}
<body class="article-page about-page privacy-page">
${masthead(site, '<a href="../members/">Members</a>')}
  <main class="wrap about">
    <article class="article__body privacy">
      <p class="digest__kicker">${esc(site.name)}</p>
      <h1>Privacy notice</h1>
      <p><em>Last updated ${esc(updated)}.</em></p>
      <p>This notice says what ${esc(site.name)}, the website and app of ${esc(network)}, keeps about you, why, who can see it, and how to have it removed.</p>

      <h2>If you only read the site</h2>
      ${counts}
      <p>Choices you make on the site, such as saved stories, your own feed and light or dark mode, are kept on your own device and are not sent to us.</p>

      <h2 id="church-finder">If you use the church finder</h2>
      <p>The <a href="../church-finder/">church finder</a> needs to know where to look. If you press <strong>Use my location</strong> and your device allows it, your position is sent over a secure connection to the map services that find churches near you. If you type a town or address instead, that is what is sent.</p>
      <p>Those services are <a href="https://www.geoapify.com/privacy-policy/" rel="noopener">Geoapify</a>, <a href="https://osmfoundation.org/wiki/Privacy_Policy" rel="noopener">OpenStreetMap</a> and, when those are busy, other public servers of OpenStreetMap data, including Photon by Komoot. We do not send them your name or your account. Your position is not sent to us and we keep no record of it; recent results are remembered only on your own device. You never have to share your location: typing a place works just as well.</p>

${newsletter ? `      <h2 id="updates">If you sign up for our emails or WhatsApp updates</h2>
      <p>We keep the email address you give and, if you ask for updates on WhatsApp, your WhatsApp number and your name if you give it. They are kept for us by <a href="https://buttondown.com/legal/privacy" rel="noopener">Buttondown</a>, the service that sends our emails. We use them only to send you our own updates. Every email has a link to unsubscribe, and you can ask us to remove your details by writing to ${mail}.</p>

` : ''}${prayerRoomBridge(site) ? privacyForVisitors(esc(short), mail) : ''}      <h2>If you sign in as a member</h2>
      <p>When you sign in to the members' area we keep:</p>
      <ul>
        <li>your email address, and your name and picture if you sign in with Google, so that we know the account is yours;</li>
        <li>what you enter in your profile: your name, country, church or ministry, your role, the teams you belong to, and a phone number if you choose to give one;</li>
${site.membersApproval !== false ? `        <li>if you ask to join a team whose links only approved people see, whether an administrator approved it;</li>
` : ''}        <li>an account number that our sign-in service gives you, and the dates your account was created and last changed.</li>
      </ul>
      <p>We use these to know who our members are, to show you the members' pages, and to contact you about ${esc(short)} prayer and ministry. We do not sell them, we do not use them for advertising, and we do not pass them to anyone outside ${esc(short)}.</p>

${prayerRoomBridge(site) ? `      <h2 id="prayer-room">If you join the Prayer Room</h2>
      <p>The Prayer Room meets on Zoom. When you press <strong>Join the Prayer Room</strong> in the members' area:</p>
      <ul>
        <li>we give Zoom your name and your email address, so that it can make a joining link that is yours alone and show your name in the room. Zoom does not email you because of this;</li>
        <li>each time you come in and leave, we keep a record of your name, the time you came in, the time you left and how long you stayed.</li>
      </ul>
      <p>We keep this record so that the prayer watch is covered and so that leaders know who is praying with us. You can see your own time in the members' area. The administrators of ${esc(short)} can see everyone's. Other members cannot see it, though everyone in the room can see who else is there, as in any Zoom meeting.</p>
      <p>Someone who joins without signing in, or by telephone, is recorded only as a guest under the name they give. Telephone numbers are not kept.</p>
      <p>Zoom also keeps its own record of meetings under <a href="https://www.zoom.com/en/trust/privacy/" rel="noopener">Zoom's privacy statement</a>. Deleting your account removes your record with us and your registration with Zoom.</p>

${altarPrivacy(esc(short), mail)}` : ''}      <h2>Where it is kept and who can see it</h2>
      <p>Member accounts and profiles${prayerRoomBridge(site) ? ', the Prayer Room record and the prayer altar,' : ''} are kept with Google Firebase, a service of Google that stores them for us.${prayerRoomBridge(site) ? ' A small program of ours on Cloudflare passes joining requests to Zoom and Zoom&rsquo;s attendance messages to Firebase, and runs the prayer altar; it keeps nothing itself.' : ''} Your profile can be seen by you and by the administrators of ${esc(short)}. Other members cannot see it.</p>
      <p>To keep you signed in, your browser stores a sign-in token on your device. Signing out removes it.</p>

      <h2>Changing or deleting your details</h2>
      <p>You can change your profile at any time in the <a href="../members/">members' area</a>. The same page has a button that deletes your account and your profile. You can also ask us to do it by writing to ${mail}.</p>

      <h2>Changes to this notice</h2>
      <p>If we begin to keep anything more${prayerRoomBridge(site) ? '' : ', such as a record of attendance at prayer,'} we will say so here first and tell members before it starts.</p>

      <h2>Contact</h2>
      <p>Questions about this notice: ${mail}.</p>
    </article>
  </main>
${footer(site)}
</body>
</html>
`;
}
