/** A stand-in for Firestore and the sign-in service, in memory, for tests of the altar that need no emulator (and no Java). */
import { toFields, fromFields } from '../bridge/store.js';

export function fakeStore() {
  const docs = new Map(); let clock = 0;
  const env = { FIREBASE_PROJECT: 'demo', FIREBASE_API_KEY: 'k', FIRESTORE_API: 'http://store.test/v1', IDENTITY_API: 'http://auth.test/v1', SITE_ORIGINS: 'https://site.example', BRIDGE_EMAIL: 'b@example.org', BRIDGE_PASSWORD: 'p' };
  const put = (path, fields) => docs.set(path, { fields, updateTime: `t${++clock}` });
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const matching = ({ from, where }) => [...docs].filter(([k, d]) => k.startsWith(`${from[0].collectionId}/`) && (where.compositeFilter?.filters || [where]).every(({ fieldFilter: f }) => JSON.stringify(d.fields[f.field.fieldPath]) === JSON.stringify(f.value)));
  const answer = async (url, { method = 'GET', body } = {}) => {
    url = String(url);
    if (url.startsWith(env.IDENTITY_API)) return json({ idToken: 'bridge', expiresIn: '3600' });
    if (url.endsWith(':commit')) {
      const writes = JSON.parse(body).writes; const [{ update, currentDocument }] = writes;
      if (!currentDocument) { // many at once
        for (const w of writes) { const k = (w.delete || w.update.name).split('/documents/')[1]; if (w.delete) docs.delete(k); else put(k, { ...docs.get(k)?.fields, ...w.update.fields }); }
        return json({});
      }
      const path = decodeURIComponent(update.name.split('/documents/')[1]); const have = docs.get(path);
      if (currentDocument.exists === false ? have : have?.updateTime !== currentDocument.updateTime) return json({ error: { status: 'FAILED_PRECONDITION' } }, 400);
      put(path, update.fields); return json({});
    }
    if (url.endsWith(':batchGet')) return json(JSON.parse(body).documents.map((name) => { const d = docs.get(name.split('/documents/')[1]); return d ? { found: { name, ...d } } : { missing: name }; }));
    if (url.endsWith(':runQuery')) {
      return json(matching(JSON.parse(body).structuredQuery).map(([k, d]) => ({ document: { name: `x/documents/${k}`, ...d } })));
    }
    if (url.endsWith(':runAggregationQuery')) return json([{ result: { aggregateFields: { n: { integerValue: String(matching(JSON.parse(body).structuredAggregationQuery.structuredQuery).length) } } } }]);
    if (method === 'PATCH') { const k = decodeURIComponent(new URL(url).pathname.split('/documents/')[1]); put(k, { ...docs.get(k)?.fields, ...JSON.parse(body).fields }); return json({}); }
    if (method === 'DELETE') { docs.delete(decodeURIComponent(url.split('/documents/')[1])); return json({}); }
    const doc = method === 'GET' && docs.get(decodeURIComponent(url.split('/documents/')[1]));
    return doc ? json(doc) : json({ error: { status: 'NOT_FOUND' } }, 404);
  };
  const person = (uid, name, over = {}) => { const profile = { name, country: 'Ghana', role: 'Member', teams: [], email: `${uid}@example.org`, ...over }; put(`members/${uid}`, toFields(profile)); return { uid, token: uid, profile }; };
  const admin = (who) => { put(`admins/${who.profile.email}`, toFields({ since: 'test' })); return who; };
  const visit = (id, uid, joinAt, leaveAt, over = {}) => put(`attendance/${id}`, toFields({ uid, joinAt: new Date(joinAt), ...(leaveAt ? { leaveAt: new Date(leaveAt) } : {}), day: joinAt.slice(0, 10), open: !leaveAt, ...over }));
  const all = (collection) => [...docs].filter(([k]) => k.startsWith(`${collection}/`)).map(([k, d]) => ({ id: k.split('/').pop(), ...fromFields(d.fields) }));
  return { env, put, all, visit, person, admin, answer, book: () => JSON.parse(docs.get('altar/book').fields.json.stringValue) };
}
