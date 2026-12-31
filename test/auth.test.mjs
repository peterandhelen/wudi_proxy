import test from 'node:test';
import assert from 'node:assert/strict';
import { Auth, createAdmin } from '../lib/auth.mjs';

const email = 'admin@example.org';
const password = 'test-only-not-an-account';
const admin = await createAdmin(email, password);

test('Only the configured administrator is accepted, with no plaintext password stored', async () => {
  assert.ok(!JSON.stringify(admin).includes(password));
  const auth = new Auth(admin, true);
  assert.equal((await auth.login({email:'other@example.org',password}, 'client')).status, 401);
  const login = await auth.login({email, password}, 'client');
  assert.equal(login.status, 200);
  const cookie = auth.cookie(login.sid);
  assert.match(cookie, /^__Host-neko=.*; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
  assert.equal(auth.session(cookie), login.sid);
  auth.logout(login.sid);
  assert.equal(auth.session(cookie), null);
  assert.match(auth.cookie(''), /Max-Age=0/);
});

test('Sessions expire and are invalidated on restart', async () => {
  const auth = new Auth(admin, false);
  const now = Date.now();
  const {sid} = await auth.login({email, password}, 'client', now);
  const cookie = auth.cookie(sid);
  assert.equal(new Auth(admin, false).session(cookie), null);
  assert.equal(auth.session(cookie, now + 12 * 3600000), null);
});

test('Login rate limit expires after the ten-minute window', async () => {
  const auth = new Auth(admin, true);
  for (let i = 0; i < 5; i++) assert.equal((await auth.login({}, 'client', 0)).status, 401);
  assert.equal((await auth.login({}, 'client', 2000)).status, 429);
  assert.equal((await auth.login({}, 'client', 600000)).status, 401);
});
