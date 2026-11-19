import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createPlatformSessionHandler } from '../supabase/functions/platform-session/handler.ts';
import { connectPlatformSession } from '../src/scripts/platform-session.ts';

const origin = 'https://palavrasdouniverso.com';
const request = (extra = {}) => new Request('https://diary.invalid/session', {
  method: 'POST', headers: { Origin: origin, Authorization: 'Bearer user-token' }, ...extra,
});
function server() {
  let user = { id: 'owner-one', email: 'owner@example.invalid', email_confirmed_at: '2026-01-01' };
  let allowed = true;
  const emails = [];
  const handler = createPlatformSessionHandler({
    authenticate: async token => token === 'user-token' ? user : null,
    claim: async () => allowed,
    issue: async email => { emails.push(email); return { tokenHash: 'a'.repeat(64), tokenType: 'magiclink' }; },
  });
  return { handler, emails, setUser: value => { user = value; }, limit: () => { allowed = false; } };
}

test('platform exchange authenticates against the source account and ignores supplied email', async () => {
  const app = server();
  const response = await app.handler(request({ body: JSON.stringify({ email: 'victim@example.invalid' }) }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(app.emails, ['owner@example.invalid']);
  assert.deepEqual(await response.json(), { tokenHash: 'a'.repeat(64), tokenType: 'magiclink' });
});

test('exchange rejects foreign origins, invalid sessions, unverified accounts and excess attempts', async () => {
  const app = server();
  assert.equal((await app.handler(request({ headers: { Origin: 'https://evil.invalid', Authorization: 'Bearer user-token' } }))).status, 403);
  assert.equal((await app.handler(request({ headers: { Origin: origin, Authorization: 'Bearer invalid' } }))).status, 401);
  app.setUser({ id: 'owner', email: 'owner@example.invalid' });
  assert.equal((await app.handler(request())).status, 401);
  app.setUser({ id: 'owner', email: 'owner@example.invalid', email_confirmed_at: 'yes', is_anonymous: true });
  assert.equal((await app.handler(request())).status, 401);
  app.setUser({ id: 'owner', email: 'owner@example.invalid', email_confirmed_at: 'yes' }); app.limit();
  assert.equal((await app.handler(request())).status, 429);
  assert.deepEqual(app.emails, []);
});

test('Diary consumes only one sign-in result from its own platform frame and nonce', async () => {
  const dom = new JSDOM('<body><p id="auth-notice"></p></body>', { url: 'https://diario.palavrasdouniverso.com/importar/' });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  const consumed = [];
  const client = { auth: {
    getUser: async () => ({ data: { user: null } }),
    verifyOtp: async value => { consumed.push(value); return { error: null }; },
  } };
  try {
    const connection = connectPlatformSession(client);
    const frame = document.querySelector('iframe');
    let sent;
    frame.contentWindow.postMessage = value => { sent = value; };
    const emit = (data, source = frame.contentWindow, sourceOrigin = origin) => window.dispatchEvent(new window.MessageEvent('message', { source, origin: sourceOrigin, data }));
    emit({ type: 'pdu:session-ready' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sent.type, 'du:session-request');
    const valid = { type: 'pdu:session-result', nonce: sent.nonce, status: 'connected', tokenHash: 'a'.repeat(64), tokenType: 'magiclink' };
    emit(valid, {}, origin); emit(valid, frame.contentWindow, 'https://evil.invalid'); emit({ ...valid, nonce: 'wrong' });
    assert.equal(consumed.length, 0);
    emit(valid); emit(valid);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(consumed, [{ token_hash: 'a'.repeat(64), type: 'magiclink' }]);
    await connection;
    assert.equal(document.querySelector('iframe'), null);
  } finally { dom.window.close(); delete globalThis.window; delete globalThis.document; }
});
