/**
 * What the bridge's two halves share: the kind of error a member may be shown, and Firestore over its REST API,
 * signed in as the bridge account. Used by worker.js (the Prayer Room) and altar.js (the prayer altar).
 */

export class Problem extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

// ---- Firestore, over its REST API ---------------------------------------------------------------------------------

const toValue = (v) => (v === null || v === undefined ? { nullValue: null }
  : typeof v === 'string' ? { stringValue: v }
    : typeof v === 'boolean' ? { booleanValue: v }
      : Number.isInteger(v) ? { integerValue: String(v) }
        : typeof v === 'number' ? { doubleValue: v }
          : v instanceof Date ? { timestampValue: v.toISOString() }
            : Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
              : { mapValue: { fields: toFields(v) } });
export const toFields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toValue(v)]));
const fromValue = (v) => ('stringValue' in v ? v.stringValue
  : 'integerValue' in v ? Number(v.integerValue)
    : 'booleanValue' in v ? v.booleanValue
      : 'doubleValue' in v ? v.doubleValue
        : 'timestampValue' in v ? v.timestampValue
          : 'arrayValue' in v ? (v.arrayValue.values || []).map(fromValue)
            : 'mapValue' in v ? fromFields(v.mapValue.fields || {})
              : null);
export const fromFields = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, fromValue(v)]));

export const docsUrl = (env) => `${env.FIRESTORE_API || 'https://firestore.googleapis.com/v1'}/projects/${env.FIREBASE_PROJECT}/databases/(default)/documents`;

/** The sign-in tokens we hold, per isolate: they last an hour and are renewed a few minutes early. */
export const held = new Map();
export async function cached(key, make) {
  const have = held.get(key);
  if (have && have.until > Date.now()) return have.token;
  const fresh = await make();
  held.set(key, fresh);
  return fresh.token;
}

/** Sign in as the bridge account. */
function bridgeToken(env) {
  return cached(`bridge:${env.FIREBASE_PROJECT}:${env.IDENTITY_API || ''}`, async () => {
    const res = await fetch(`${env.IDENTITY_API || 'https://identitytoolkit.googleapis.com/v1'}/accounts:signInWithPassword?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${String(env.SITE_ORIGINS || '').split(',')[0].trim()}/` },
      body: JSON.stringify({ email: env.BRIDGE_EMAIL, password: env.BRIDGE_PASSWORD, returnSecureToken: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.idToken) throw new Problem(502, 'bridge-sign-in', `The bridge account could not sign in (${res.status} ${data?.error?.message || ''})`);
    return { token: data.idToken, until: Date.now() + (Number(data.expiresIn || 3600) - 300) * 1000 };
  });
}

export async function store(env, method, url, body, token) {
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token || await bridgeToken(env)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}
export const storeFailed = (what, r) => new Problem(502, 'store', `${what} failed (${r.status} ${r.data?.error?.status || r.data?.[0]?.error?.status || ''})`);

/** Read one document as the bridge (or as `token`); null when it does not exist. */
export async function getDoc(env, path, token) {
  const r = await store(env, 'GET', `${docsUrl(env)}/${path}`, null, token);
  if (r.status === 404) return null;
  if (!r.ok) { const p = storeFailed(`Reading ${path.split('/')[0]}`, r); p.storeStatus = r.status; throw p; }
  return fromFields(r.data.fields);
}
/** Set the given fields of one document, leaving its other fields alone. */
export async function setDoc(env, path, data) {
  const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const r = await store(env, 'PATCH', `${docsUrl(env)}/${path}?${mask}`, { fields: toFields(data) });
  if (!r.ok) throw storeFailed(`Writing ${path.split('/')[0]}`, r);
}
export async function deleteDoc(env, path) {
  const r = await store(env, 'DELETE', `${docsUrl(env)}/${path}`);
  if (!r.ok && r.status !== 404) throw storeFailed(`Deleting ${path.split('/')[0]}`, r);
}
/** Many documents of one collection at once, so that a long list never meets the limit on outside requests: `data(doc)` gives the fields to set, or null to delete. */
export async function writeAll(env, collection, docs, data) {
  const url = docsUrl(env); const base = `${url.slice(url.indexOf('projects/'))}/${collection}/`;
  for (let i = 0; i < docs.length; i += 200) {
    const r = await store(env, 'POST', `${url}:commit`, { writes: docs.slice(i, i + 200).map((d) => {
      const fields = data(d);
      return fields ? { update: { name: base + d.id, fields: toFields(fields) }, updateMask: { fieldPaths: Object.keys(fields) } } : { delete: base + d.id };
    }) });
    if (!r.ok) throw storeFailed(`Writing ${collection}`, r);
  }
}
const equals = (field, value) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: toValue(value) } });
const where = (collection, filters) => ({ from: [{ collectionId: collection }], where: filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } } });
/** The documents of a collection whose fields equal the given values: [{ id, ...fields }]. */
export async function find(env, collection, match) {
  const r = await store(env, 'POST', `${docsUrl(env)}:runQuery`, { structuredQuery: where(collection, Object.entries(match).map(([k, v]) => equals(k, v))) });
  if (!r.ok || !Array.isArray(r.data)) throw storeFailed(`Searching ${collection}`, r);
  return r.data.filter((x) => x.document).map((x) => ({ id: x.document.name.split('/').pop(), ...fromFields(x.document.fields) }));
}
/** How many documents match, without reading them. */
export async function count(env, collection, match) {
  const r = await store(env, 'POST', `${docsUrl(env)}:runAggregationQuery`, { structuredAggregationQuery: { structuredQuery: where(collection, Object.entries(match).map(([k, v]) => equals(k, v))), aggregations: [{ alias: 'n', count: {} }] } });
  if (!r.ok || !Array.isArray(r.data)) throw storeFailed(`Counting ${collection}`, r);
  return Number(r.data[0]?.result?.aggregateFields?.n?.integerValue || 0);
}

// ---- one JSON document, changed safely ----------------------------------------------------------------------------

export async function load(env, name) {
  const r = await store(env, 'GET', `${docsUrl(env)}/altar/${name}`);
  if (r.status === 404) return { data: null, version: null };
  if (r.status === 403) throw new Problem(503, 'rules', 'The new access rules have not been published in Firebase yet.');
  if (!r.ok) throw storeFailed('Reading altar', r);
  let data = null;
  try { data = JSON.parse(r.data.fields.json.stringValue); } catch { throw new Problem(500, 'store', `altar/${name} does not hold readable data`); } // never treated as empty: that would wipe it
  return { data, version: r.data.updateTime };
}

/** Change a document with `fn(data)`. Tried again when somebody else wrote first; not written when fn returns false. */
export async function change(env, name, blank, fn) {
  for (let attempt = 0; attempt < 7; attempt++) {
    const { data, version } = await load(env, name);
    const next = { ...structuredClone(blank), ...(data || {}) };
    const result = await fn(next);
    if (result === false) return { data: next, result };
    const url = docsUrl(env);
    const r = await store(env, 'POST', `${url}:commit`, { writes: [{
      update: { name: `${url.slice(url.indexOf('projects/'))}/altar/${name}`, fields: { json: { stringValue: JSON.stringify(next) }, updatedAt: { timestampValue: new Date().toISOString() } } },
      currentDocument: version ? { updateTime: version } : { exists: false },
    }] });
    if (r.ok) return { data: next, result };
    const status = r.data?.error?.status || '';
    if (r.status === 403) throw new Problem(503, 'rules', 'The new access rules have not been published in Firebase yet.');
    if (!(r.status === 409 || status === 'FAILED_PRECONDITION' || status === 'ABORTED')) throw storeFailed('Writing altar', r);
    await new Promise((ok) => setTimeout(ok, 40 * (attempt + 1) + Math.random() * 120));
  }
  throw new Problem(503, 'busy', 'Many people are choosing at once. Please try again in a moment.');
}

/** Several of them in one request: { name: data }, without those that do not exist. */
export async function loadMany(env, names) {
  const url = docsUrl(env); const base = `${url.slice(url.indexOf('projects/'))}/altar/`;
  const r = await store(env, 'POST', `${url}:batchGet`, { documents: names.map((n) => base + n) });
  if (r.status === 403) throw new Problem(503, 'rules', 'The new access rules have not been published in Firebase yet.');
  if (!r.ok || !Array.isArray(r.data)) throw storeFailed('Reading altar', r);
  return Object.fromEntries(r.data.filter((x) => x.found).map((x) => [x.found.name.split('/').pop(), JSON.parse(x.found.fields.json.stringValue)]));
}
