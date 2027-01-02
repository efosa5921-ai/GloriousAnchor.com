/**
 * The page markup of the prayer altar in the members' area: the member's own times, tabs, the timetable of watches, prayer requests and the
 * daily guide. Filled in by src/members/altar.js from what the bridge (bridge/altar.js) answers.
 */

export const altarTabs = () => `        <section class="altar__times" id="mTimes" aria-label="Your prayer times" hidden></section>
        <section class="altar__times altar__nudge" id="mNudge" aria-label="Reminders" hidden></section>
        <nav class="altar__tabs" id="mTabs" aria-label="Members' area" hidden>
          <button type="button" data-tab="home">Home</button>
          <button type="button" data-tab="altar">Prayer altar</button>
          <button type="button" data-tab="requests">Requests</button>
          <button type="button" data-tab="guide">Today</button>
        </nav>
`;

/** Above the sign-in, for somebody who has opened a private invitation. */
export const altarInvite = () => `      <div class="invite" id="cInvite" hidden>
        <p class="invite__step" id="cStep"></p>
        <h2 class="invite__title" id="cStepTitle"></h2>
        <p id="cStepHelp"></p>
        <form id="cPaste" hidden novalidate>
          <label for="cPasted">Your invitation link</label>
          <input id="cPasted" name="link" type="url" autocomplete="off" placeholder="Paste it here">
          <button class="btn" type="submit">Carry on</button>
        </form>
        <p class="invite__later" id="cLaterRow" hidden><button type="button" class="members__link" id="cLater">Not now. Take me to the members' area</button></p>
      </div>
`;

/** At the top of the first tab: notices and, for administrators, a form for a new notice. */
export const altarHome = () => `          <div id="hNotices"></div>
          <div class="members__card" id="cCard" hidden>
            <h2>Serve on the prayer watch</h2>
            <p id="cState"></p>
            <button class="btn" type="button" id="cRetry" hidden>Try again</button>
            <form id="cForm" novalidate>
              <div id="cRoleRow">
                <label for="cRole">Your role</label>
                <select id="cRole" name="role" required></select>
              </div>
              <div id="cSpanRow" hidden>
                <p class="altar__ask" id="cSpanAsk">How long will you pray each time?</p>
                <div class="altar__modes" id="cSpans" role="group" aria-labelledby="cSpanAsk"></div>
              </div>
              <label for="cTime">Your prayer time <span class="members__opt">(in your own time)</span></label>
              <select id="cTime" name="time" required aria-describedby="cPicked"></select>
              <p class="members__small" id="cPicked" aria-live="polite"></p>
              <label class="members__check"><input type="checkbox" name="agree"> <span>I understand that a record is kept of whether I keep each of my prayer times, as the <a href="../privacy/#prayer-altar" target="_blank" rel="noopener">privacy notice</a> says. Only the administrators see it.</span></label>
              <button class="btn" type="submit" id="cSend">Send to an administrator</button>
            </form>
          </div>
`;

export const altarNoticeForm = () => `          <form class="members__card" id="hNoticeForm" hidden novalidate>
            <h2>Put up a notice</h2>
            <p class="members__small">Only administrators see this form. The notice appears at the top of every member's page.</p>
            <label for="nTitle">Heading</label>
            <input id="nTitle" name="title" type="text" maxlength="80" required>
            <label for="nText">What you want to say</label>
            <textarea id="nText" name="text" rows="4" maxlength="600" required></textarea>
            <label for="nDays">Days to keep it up</label>
            <input id="nDays" name="days" type="number" min="1" max="60" value="7" required>
            <label class="members__check"><input type="checkbox" name="push"> <span>Also send it to phones that have reminders on</span></label>
            <button class="btn" type="submit">Put it up</button>
          </form>
`;

export const altarSections = () => `        <div id="tAltar" hidden>
          <div class="members__card">
            <h2>The prayer altar</h2>
            <p>Prayer day and night until the Lord returns, kept by our members. Each watch is led by one of our pastors. Choose a time you can keep every week: the weekdays, the weekend, or single days, and one hour or more. Whoever leads a watch keeps all of it. Weekdays and weekend are kept by different people, so choose one or the other.</p>
            <div id="aGate" hidden></div>
            <p class="altar__jump" id="aJump" hidden>Go to: <button type="button" class="members__link" data-to="aGlance">All times</button> <button type="button" class="members__link" data-to="aBoard">Choose a time</button> <button type="button" class="members__link" data-to="aClaims" id="aJumpClaims">To confirm</button> <button type="button" class="members__link" data-to="aRegister">Register</button> <button type="button" class="members__link" data-to="aAllow">Allowances</button> <button type="button" class="members__link" data-to="aSetup">Set up</button></p>
            <h3>My prayer times</h3>
            <div id="aMine"></div>
            <div id="aRemind" class="altar__remind"></div>
          </div>
          <div class="members__card" id="aLead" hidden>
            <h2>The group you lead</h2>
            <p class="members__small">These members have chosen your time. Please keep their names within the group.</p>
            <div id="aLeads"></div>
          </div>
          <div class="members__card" id="aGlance" hidden>
            <h2>All times at a glance</h2>
            <p class="members__small">Only administrators see this card, because it has names. Green is taken, gold is waiting for you to confirm, and red is free.</p>
            <p id="lSum"></p>
            <table class="glance">
              <thead><tr><th scope="col">Time</th><th scope="col">Monday to Friday</th><th scope="col">Saturday and Sunday</th></tr></thead>
              <tbody id="lRows"></tbody>
            </table>
            <p class="members__small" id="lZone"></p>
          </div>
          <div class="members__card" id="aBoard">
            <h2 id="aBoardTitle">Choose your prayer time</h2>
            <p class="altar__flag" id="aChanging" role="status" hidden></p>
            <h3 class="altar__step">1. Which days?</h3>
            <div class="altar__modes" id="aModes" role="group" aria-label="Which days">
              <button type="button" data-mode="weekdays"><strong>Weekdays</strong><small>Monday to Friday, GMT</small></button>
              <button type="button" data-mode="weekend"><strong>Weekend</strong><small>Saturday and Sunday, GMT</small></button>
              <button type="button" data-mode="one"><strong>Single days</strong><small>One day at a time</small></button>
            </div>
            <div id="aSpanBox" hidden>
              <h3 class="altar__step">2. For how long?</h3>
              <div class="altar__modes" id="aSpans" role="group" aria-label="For how long"></div>
            </div>
            <h3 class="altar__step" id="aWhich">2. Which time?</h3>
            <div class="altar__days" id="aDays" role="group" aria-label="Day of the week"></div>
            <h3 class="altar__dayname" id="aDayName"></h3>
            <ul class="altar__slots" id="aSlots"></ul>
            <p class="members__small" id="aZone"></p>
            <p id="aCover"></p>
            <div class="altar__cover" aria-hidden="true"><i id="aBar"></i></div>
          </div>
          <div class="members__card" id="aRecord" hidden>
            <h2>My record</h2>
            <p id="aRecordText"></p>
            <p class="members__small">Only you and the administrators can see this.</p>
          </div>
          <div class="members__card" id="aClaims" hidden>
            <h2>Waiting for you to confirm</h2>
            <p class="members__small">Only administrators see this card. People you invite with the private link choose their role and one prayer watch. Nothing happens until you confirm.</p>
            <ul class="members__people" id="cRows"></ul>
            <p id="cNone">Nobody is waiting.</p>
            <details class="altar__more"><summary id="cDone">Confirmed</summary><ul class="members__people" id="cConfirmed"></ul></details>
            <details class="altar__more"><summary>The private link</summary>
              <p id="cLinkText"></p>
              <div id="cForBox" hidden>
                <label for="cFor">Who is this invitation for?</label>
                <select id="cFor"></select>
                <label for="cForDays">Which days?</label>
                <select id="cForDays"><option value="">They choose</option><option value="weekdays">Weekdays only</option><option value="weekend">Weekend only</option></select>
              </div>
              <p class="members__tools" id="cLinkTools"></p>
            </details>
            <details class="altar__more"><summary>The roles to choose from</summary>
              <p class="members__small">Those you invite see the names of the roles. They do not see the units. Whoever takes only some of the hours of a watch is given that part of the units for prayer times.</p>
              <form id="cRoles" novalidate>
                <label for="cWhich">Role</label>
                <select id="cWhich" name="which"></select>
                <label for="cTitle">Name of the role</label>
                <input id="cTitle" name="title" type="text" maxlength="60" required>
                <label for="cPray">Units for a full month of weekday prayer times</label>
                <input id="cPray" name="pray" type="number" min="0" max="1000" step="0.01">
                <label for="cWeekend">Units for a full month of weekend prayer times</label>
                <input id="cWeekend" name="weekend" type="number" min="0" max="1000" step="0.01">
                <label for="cFixed">Units always given, whatever the attendance</label>
                <input id="cFixed" name="fixed" type="number" min="0" max="1000" step="0.01">
                <label class="members__check"><input type="checkbox" name="leads"> <span>Leads the watch</span></label>
                <label class="members__check"><input type="checkbox" name="single"> <span>Takes the prayer partner's place, one at each time</span></label>
                <label class="members__check"><input type="checkbox" name="only"> <span>Only one person in the whole organization has this role</span></label>
                <button class="btn" type="submit">Save</button>
                <button class="members__link" type="button" id="cRemove" hidden>Remove this role</button>
              </form>
            </details>
          </div>
          <div class="members__card" id="aRegister" hidden>
            <h2>The register</h2>
            <p class="members__small">Only administrators see this card. For the people you put on it, it shows whether each of their prayer times was kept, from what the Prayer Room records when they come in with their own Join button. Everybody else simply prays with us and is never marked.</p>
            <label for="gMonth">Month</label>
            <select id="gMonth"></select>
            <ul class="members__people" id="gRows"></ul>
            <p id="gNone" hidden></p>
            <button class="btn btn--ghost" type="button" id="gCsv" hidden>Download this month for a spreadsheet</button>
            <details class="altar__more"><summary id="gWho">Who is on the register</summary>
              <p class="members__small">Please tell people before you put them on it. They are counted from their next prayer time.</p>
              <div id="gPeople"></div>
            </details>
            <details class="altar__more"><summary>What counts as late, absent and excused</summary>
              <form id="gRules" novalidate>
                <label for="gLate">Late: this many minutes after the start is still on time</label>
                <input id="gLate" name="late" type="number" min="0" max="60" required>
                <label for="gStay">Absent: in the room for less than this much of the time (per cent)</label>
                <input id="gStay" name="stay" type="number" min="1" max="100" required>
                <label for="gNotice">Excused: told us at least this many hours before</label>
                <input id="gNotice" name="notice" type="number" min="0" max="168" required>
                <p class="members__small">A change applies to everything already recorded as well.</p>
                <button class="btn" type="submit">Save</button>
              </form>
            </details>
          </div>
          <div class="members__card" id="aAllow" hidden>
            <h2>Allowances</h2>
            <p class="members__small">Only administrators see this card. It works out the month chosen in the register above, in two payments: the 1st to the 15th, and the 16th to the end. Together they come to the whole month. Nothing is paid from here.</p>
            <label for="pHalf">Payment</label>
            <select id="pHalf"></select>
            <h3 id="pMonth"></h3>
            <ul class="members__people" id="pRows"></ul>
            <p id="pNone" hidden>Nobody has units yet. Give people theirs below.</p>
            <p id="pTotal" hidden></p>
            <button class="btn" type="button" id="pApprove" hidden>Approve this payment</button>
            <button class="btn btn--ghost" type="button" id="pCsv" hidden>Download for a spreadsheet</button>
            <button class="members__link" type="button" id="pUndo" hidden>Take back the approval</button>
            <details class="altar__more"><summary>Give a person units</summary>
              <form id="pPerson" novalidate>
                <label for="pWho">Member</label>
                <select id="pWho" name="who"></select>
                <label for="pPray">Units for a full month of prayer times</label>
                <input id="pPray" name="pray" type="number" min="0" max="1000" step="0.01">
                <label for="pFull">A full month is</label>
                <select id="pFull" name="group"><option value="weekdays">Every weekday</option><option value="weekend">Every Saturday and Sunday</option><option value="daily">Every day</option></select>
                <label for="pFixed">Units always given in a month, whatever the attendance</label>
                <input id="pFixed" name="fixed" type="number" min="0" max="1000" step="0.01" value="0">
                <button class="btn" type="submit">Save</button>
                <button class="members__link" type="button" id="pRemove" hidden>Take away their units</button>
              </form>
            </details>
            <details class="altar__more"><summary>Value of a unit, and the rules</summary>
              <form id="pSettings" novalidate>
                <p class="members__small" id="pUnit"></p>
                <label for="pValue">One unit is worth</label>
                <input id="pValue" name="unit" type="number" min="0" step="0.01" required>
                <label for="pCurrency">Currency (three letters)</label>
                <input id="pCurrency" name="currency" type="text" maxlength="3" required>
                <label for="pRate">How much of that currency buys one US dollar</label>
                <input id="pRate" name="rate" type="number" min="0.01" step="0.01" required>
                <label for="pLate">Late: per cent of a prayer time that is given</label>
                <input id="pLate" name="late" type="number" min="0" max="100" required>
                <label for="pExcused">Excused: per cent of a prayer time that is given</label>
                <input id="pExcused" name="excused" type="number" min="0" max="100" required>
                <button class="btn" type="submit">Save</button>
              </form>
            </details>
          </div>
          <div class="members__card" id="aSetup" hidden>
            <h2>Set up the altar</h2>
            <p class="members__small">Only administrators see this card. To name a leader, choose the days above, then press Manage beside the time.</p>
            <div id="aTodo"></div>
            <form id="aSettings" novalidate>
              <label for="aLength">How long each watch lasts</label>
              <select id="aLength" name="hours"><option value="1">1 hour (168 watches a week)</option><option value="2">2 hours (84 watches a week)</option><option value="3">3 hours (56 watches a week)</option><option value="4">4 hours (42 watches a week)</option><option value="6">6 hours (28 watches a week)</option></select>
              <label for="aFirst">Watches start at <span class="members__opt">(your own time today)</span></label>
              <select id="aFirst" name="first"></select>
              <label for="aUsual">Places in each watch</label>
              <input id="aUsual" name="places" type="number" min="1" max="100" required>
              <label for="aMost">Watches one member may hold <span class="members__opt">(5 for a weekday team, 7 for every day)</span></label>
              <input id="aMost" name="most" type="number" min="1" max="14" required>
              <button class="btn" type="submit">Save</button>
            </form>
            <label class="members__check altar__alert"><input type="checkbox" id="aAlert"> <span>Tell me when nobody has come into the Prayer Room ten minutes after a watch began</span></label>
            <h3>The host key for leaders</h3>
            <p class="members__small" id="kState"></p>
            <form id="kForm" autocomplete="off" novalidate>
              <label for="kKey">Host key from Zoom</label>
              <input id="kKey" type="password" inputmode="numeric" autocomplete="off" maxlength="12" required>
              <p class="members__small">With it, the leader on duty can mute people in the Prayer Room. Only they are shown it, during their own watch. Find it on your <a href="https://zoom.us/profile" target="_blank" rel="noopener">Zoom profile</a>, signed in to the account that hosts the room, beside &ldquo;Host Key&rdquo;. When a leader steps down, change it in Zoom and then here.</p>
              <button class="btn" type="submit">Save the host key</button>
              <button class="members__link" type="button" id="kRemove" hidden>Remove it</button>
            </form>
          </div>
        </div>
        <div id="tRequests" hidden>
          <div class="members__card">
            <h2>Prayer requests</h2>
            <div id="rGate" hidden></div>
            <p>Tell us what you would like prayer for, and pray for others.</p>
            <form id="rForm" novalidate>
              <label for="rText">Your request</label>
              <textarea id="rText" name="text" rows="4" maxlength="600" required></textarea>
              <p class="members__small">Please do not give another person's full name or private details without their permission.</p>
              <label for="rWho">Who may see it</label>
              <select id="rWho" name="who"><option value="members">Every member, once an administrator has read it</option><option value="leaders">Only administrators and watch leaders</option></select>
              <label class="members__check"><input type="checkbox" name="anon"> <span>Do not show my name to members <span class="members__opt">(administrators, and leaders for a leaders-only request, can still see it)</span></span></label>
              <button class="btn" type="submit">Ask for prayer</button>
            </form>
          </div>
          <div class="members__card" id="vCard" hidden>
            <h2>From visitors</h2>
            <p class="members__small">Only administrators see this card. These people wrote to us on the public pages.</p>
            <p id="vState"></p>
            <ul class="altar__prayers" id="vList"></ul>
          </div>
          <div class="members__card" id="rWaiting" hidden>
            <h2>Waiting for you to read</h2>
            <p class="members__small">Only administrators see this card.</p>
            <ul class="altar__prayers" id="rQueue"></ul>
          </div>
          <div class="members__card">
            <h2>Pray for these</h2>
            <ul class="altar__prayers" id="rList"></ul>
            <p class="members__small" id="rNone" hidden>There are no requests just now.</p>
            <p class="members__small">Requests come down after thirty days. If you or someone else is in danger, please call your local emergency number first.</p>
          </div>
        </div>
        <div id="tGuide" hidden>
          <div class="members__card">
            <div id="gGate" hidden></div>
            <div id="gBody"></div>
          </div>
        </div>
`;

/** What the privacy notice says about it. `short` is the network's short name, already escaped. */
export const altarPrivacy = (short, mail) => `      <h2 id="prayer-altar">If you take a watch on the prayer altar</h2>
      <p>We keep the watches you choose, any change you are waiting for, and whether you have told us you will miss one. Other members see how many people are on a watch and the name of the pastor who leads it, not who else is on it. The pastor who leads your watch sees your name and country. The administrators of ${short} see every watch.</p>
      <p>Some members are asked to be on a register. For them only, we also keep, for each of their watches, whether they came, when, for how long, and whether they told us beforehand. Only the administrators see it, and they tell a member before putting them on it. It is kept for about thirteen months. When an account is deleted the name is removed from it, and what is left no longer says whose it was.</p>
      <p>If you are invited to serve on a watch, we keep the role and the time you ask for, and when you agreed to the record, until an administrator removes it or you delete your account.</p>
      <p>Where the ministry gives somebody an allowance, the administrators also keep how it is worked out and what was approved for each month. Only they see it. Approved months are kept for our accounts, without the name once an account is deleted.</p>

      <h2 id="prayer-requests">If you ask for prayer</h2>
      <p>We keep what you write, your name and how many people have prayed. You choose whether every member may see the request or only administrators and watch leaders, and whether your name is shown to members. An administrator reads a request before members see it. A request may say something about health, family or faith, so please write only what you are content for those people to read. You can remove yours at any time, and requests are deleted after thirty days.</p>

      <h2 id="reminders">Reminders of your prayer time</h2>
      <p><strong>By email.</strong> If you have a prayer time, we may email you half an hour before it, at the address in your profile. We keep that address with your time zone for this. You can turn these emails off in the members' area or with the link at the foot of each one. They are sent for us by <a href="https://resend.com/legal/privacy-policy" rel="noopener">Resend</a>, which receives your address and the message.</p>
      <p><strong>On your phone or computer,</strong> only if you turn them on. Your browser gives us an address for sending messages to that device, and we keep it with your time zone. Messages are encrypted and travel through the service of whoever makes your browser (Google, Apple, Mozilla or Microsoft). Turning reminders off removes the address. We send reminders of your watch, changes to it, news of your own request, and notices from ${short}.</p>
      <p>Deleting your account removes your watches, your requests and your reminders. Questions: ${mail}.</p>

`;
