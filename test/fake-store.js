/** A stand-in for Firestore and the sign-in service, in memory, for tests of the altar that need no emulator (and no Java). */
import { toFields } from '../bridge/store.js';

export function fakeStore() {
  const docs = new Map(); let clock = 0;
  const env = { FIREBASE_PROJECT: 'demo', FIREBASE_API_KEY: 'k', FIRESTORE_API: 'http://store.test/v1', IDENTITY_API: 'http://auth.test/v1', SITE_ORIGINS: 'https://site.example', BRIDGE_EMAIL: 'b@example.org', BRIDGE_PASSWORD: 'p' };
  const put = (path, fields) => docs.set(path, { fields, updateTime: `t${++clock}` });
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const answer = async (url, { method = 'GET', body } = {}) => {
    url = String(url);
    if (url.startsWith(env.IDENTITY_API)) return json({ idToken: 'bridge', expiresIn: '3600' });
    if (url.endsWith(':commit')) {
      const [{ update, currentDocument }] = JSON.parse(body).writes; const path = decodeURIComponent(update.name.split('/documents/')[1]); const have = docs.get(path);
      if (currentDocument.exists === false ? have : have?.updateTime !== currentDocument.updateTime) return json({ error: { status: 'FAILED_PRECONDITION' } }, 400);
      put(path, update.fields); return json({});
    }
    const doc = method === 'GET' && docs.get(decodeURIComponent(url.split('/documents/')[1]));
    return doc ? json(doc) : json({ error: { status: 'NOT_FOUND' } }, 404);
  };
  const person = (uid, name, over = {}) => { const profile = { name, country: 'Ghana', role: 'Member', teams: [], email: `${uid}@example.org`, ...over }; put(`members/${uid}`, toFields(profile)); return { uid, token: uid, profile }; };
  const admin = (who) => { put(`admins/${who.profile.email}`, toFields({ since: 'test' })); return who; };
  return { env, person, admin, answer, book: () => JSON.parse(docs.get('altar/book').fields.json.stringValue) };
}
