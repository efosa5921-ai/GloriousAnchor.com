import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { upkeep } from '../bridge/worker.js';
import { held, toFields } from '../bridge/store.js';
import { fakeStore } from './fake-store.js';

const real = globalThis.fetch; after(() => { globalThis.fetch = real; });

test('upkeep keeps "request permission to unmute" on for the room, and asks Zoom only when it is off', async () => {
  held.clear(); const s = fakeStore(); const sent = []; const settings = { approval_type: 1, request_permission_to_unmute_participants: false };
  Object.assign(s.env, { ZOOM_API: 'http://zoom.test/v2', ZOOM_OAUTH: 'http://zoom.test/oauth', ZOOM_CLIENT_ID: 'c', ZOOM_CLIENT_SECRET: 's', ZOOM_ACCOUNT_ID: 'a' });
  const occurrences = Array.from({ length: 60 }, (_, i) => ({ start_time: new Date(Date.now() + (i + 1) * 864e5).toISOString() }));
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const m = init.method || 'GET';
    if (u.startsWith('http://zoom.test/oauth')) return Response.json({ access_token: 'z', expires_in: 3600 });
    if (u.includes('/registrants')) return Response.json({ registrants: [] });
    if (u === 'http://zoom.test/v2/meetings/1' && m === 'PATCH') { const b = JSON.parse(init.body); sent.push(b); Object.assign(settings, b.settings); return new Response(null, { status: 204 }); }
    if (u === 'http://zoom.test/v2/meetings/1') return Response.json({ id: 1, status: 'waiting', settings, occurrences });
    if (m === 'GET' && u.includes('/documents/bridge/room')) return Response.json({ fields: toFields({ meetingId: '1' }) });
    if (m === 'GET' && u.includes('/documents/room/state')) return Response.json({ fields: toFields({ open: false, count: 0 }) });
    if (u.endsWith(':runQuery')) return Response.json([]); // nobody is in the room and no link is on
    return s.answer(url, init);
  };
  assert.ok((await upkeep(s.env)).some((d) => /agree to be unmuted/.test(d))); assert.deepEqual(sent, [{ settings: { request_permission_to_unmute_participants: true } }]);
  assert.ok(!(await upkeep(s.env)).some((d) => /unmuted/.test(d))); assert.equal(sent.length, 1);
});
