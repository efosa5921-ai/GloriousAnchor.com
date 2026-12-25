/**
 * The few owner-side jobs the members' area needs, done from GitHub Actions with the project's service account
 * (secret FIREBASE_SERVICE_ACCOUNT): publish firestore.rules, and keep the list of administrators.
 * Plain HTTPS calls to Google's own services; no extra packages. This repository is public, so nothing here ever
 * logs an email address, an account id or any part of the key.
 */
import { createSign } from 'node:crypto';

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** The service account from the secret, or null when the secret is missing or is not the downloaded key file. */
export function serviceAccount(raw) {
  try {
    const sa = JSON.parse(String(raw || '').trim());
    return sa && sa.type === 'service_account' && sa.project_id && sa.client_email && sa.private_key ? sa : null;
  } catch { return null; }
}

/** The signed request that Google exchanges for an access token. */
export function assertion(sa, { now = Date.now(), scope = 'https://www.googleapis.com/auth/cloud-platform' } = {}) {
  const iat = Math.floor(now / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const body = b64({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 600 });
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(sa.private_key).toString('base64url');
  return `${head}.${body}.${sig}`;
}

export async function accessToken(sa, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: assertion(sa) }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Google refused the service account (${res.status} ${json.error || ''}). Is the secret the whole key file?`);
  return json.access_token;
}

async function call(fetchImpl, token, method, url, body) {
  const res = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}
const fail = (what, r) => new Error(`${what} failed (${r.status} ${r.json?.error?.status || ''}): ${String(r.json?.error?.message || '').slice(0, 200)}`);

/** Publish the rules: store them as a new ruleset, then point the database at it. */
export async function deployRules(sa, source, { fetchImpl = fetch, token } = {}) {
  const t = token || await accessToken(sa, { fetchImpl });
  const api = `https://firebaserules.googleapis.com/v1/projects/${sa.project_id}`;
  const made = await call(fetchImpl, t, 'POST', `${api}/rulesets`, { source: { files: [{ name: 'firestore.rules', content: source }] } });
  if (!made.ok) throw fail('Storing the rules', made); // a mistake in the rules is reported here, and nothing changes
  const release = { name: `projects/${sa.project_id}/releases/cloud.firestore`, rulesetName: made.json.name };
  let put = await call(fetchImpl, t, 'PATCH', `${api}/releases/cloud.firestore`, { release });
  if (put.status === 404) put = await call(fetchImpl, t, 'POST', `${api}/releases`, release);
  if (!put.ok) throw fail('Switching the database to the new rules', put);
  return made.json.name.split('/').pop();
}

/** The emails in the MEMBERS_ADMINS secret: separated by commas, spaces or new lines. */
export const adminEmails = (raw) => [...new Set(String(raw || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];

/**
 * Make the administrators exactly the people in `emails` who have signed in at least once. Returns counts only.
 * Someone who has not signed in yet is counted as `waiting`; run it again after they have.
 */
export async function syncAdmins(sa, emails, { fetchImpl = fetch, token, now = new Date() } = {}) {
  const t = token || await accessToken(sa, { fetchImpl });
  const docs = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
  let users = [];
  if (emails.length) {
    const found = await call(fetchImpl, t, 'POST', `https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:lookup`, { email: emails });
    if (!found.ok) throw fail('Looking up the administrators', found);
    users = (found.json.users || []).filter((u) => u.emailVerified && emails.includes(String(u.email || '').toLowerCase()));
  }
  const want = new Set(users.map((u) => u.localId));
  const listed = await call(fetchImpl, t, 'GET', `${docs}/admins?pageSize=300`);
  if (!listed.ok) throw fail('Reading the administrators', listed);
  const have = new Set((listed.json.documents || []).map((d) => d.name.split('/').pop()));
  let added = 0; let removed = 0;
  for (const uid of want) {
    if (have.has(uid)) continue;
    const r = await call(fetchImpl, t, 'PATCH', `${docs}/admins/${uid}`, { fields: { since: { timestampValue: now.toISOString() } } });
    if (!r.ok) throw fail('Adding an administrator', r);
    added += 1;
  }
  for (const uid of have) {
    if (want.has(uid)) continue;
    const r = await call(fetchImpl, t, 'DELETE', `${docs}/admins/${uid}`);
    if (!r.ok) throw fail('Removing an administrator', r);
    removed += 1;
  }
  return { listed: emails.length, admins: want.size, added, removed, waiting: emails.length - want.size };
}
