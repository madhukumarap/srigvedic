const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createAuthRouter } = require('../src/routes/auth');
const { signRegistration, signAccess } = require('../src/lib/authTokens');
const passwordHash = 'not-a-real-hash';
const env = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-only-secret-1234567890-1234567890',
  AUTH_REGISTRATION_FLOW: 'otp-first',
};
const existingPhone = '9876543210',
  newPhone = '9876543211',
  adminPhone = '9876543212';

async function setup(t, mode = 'otp-first') {
  const settings = { ...env, AUTH_REGISTRATION_FLOW: mode };
  const users = [
    { id: 1, phone: existingPhone, name: 'Existing', role: 'CUSTOMER', isActive: true, passwordHash },
    { id: 2, phone: adminPhone, name: 'Admin', role: 'SUPER_ADMIN', isActive: true, passwordHash },
  ];
  const issued = new Set();
  const otp = {
    async sendOtp(phone) {
      issued.add(phone);
      return { expiresInSeconds: 300, resendAfterSeconds: 30 };
    },
    async verifyOtp(phone, code) {
      return code === '178697' && issued.delete(phone);
    },
  };
  const prisma = {
    user: {
      async findUnique({ where }) {
        return users.find((u) => Object.entries(where).every(([k, v]) => u[k] === v)) || null;
      },
      async create({ data }) {
        const user = { id: users.length + 1, isActive: true, ...data };
        users.push(user);
        return user;
      },
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', createAuthRouter({ prisma, otp, env: settings }));
  app.use((e, req, res, next) => res.status(500).json({ message: e.message }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v1/auth';
  async function post(path, body, token, method = 'POST') {
    const response = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  return { post, users, issued, settings };
}
test('existing user receives access token, no password hash, and /me works', async (t) => {
  const { post } = await setup(t);
  const sent = await post('/send-otp', { phone: '+91 ' + existingPhone });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.phone, existingPhone);
  let result = await post('/verify-otp', { phone: existingPhone, otp: '178697' });
  assert.equal(result.status, 200);
  assert.ok(result.body.token);
  assert.equal(result.body.user.passwordHash, undefined);
  assert.equal((await post('/me', undefined, result.body.token, 'GET')).status, 200);
  assert.equal((await post('/verify-otp', { phone: existingPhone, otp: '178697' })).status, 400);
});
test('new phone gets registration JWT, restricted from /me; completion creates customer', async (t) => {
  const { post, users } = await setup(t);
  await post('/send-otp', { phone: newPhone });
  const verify = await post('/verify-otp', { phone: newPhone, otp: '178697' });
  assert.equal(verify.status, 200);
  assert.equal(verify.body.requiresProfile, true);
  assert.equal(verify.body.token, undefined);
  const registrationToken = verify.body.registrationToken;
  assert.ok(registrationToken);
  assert.equal((await post('/me', undefined, registrationToken, 'GET')).status, 401);
  assert.equal(
    (await post('/profile', { name: 'New person', phone: existingPhone }, registrationToken)).status,
    403,
  );
  const complete = await post(
    '/profile',
    { name: 'New person', role: 'SUPER_ADMIN' },
    registrationToken,
    'PATCH',
  );
  assert.equal(complete.status, 201);
  assert.equal(complete.body.user.role, 'CUSTOMER');
  assert.equal(users.length, 3);
  assert.equal((await post('/me', undefined, complete.body.token, 'GET')).status, 200);
  assert.equal((await post('/profile', { name: 'Replay' }, registrationToken)).status, 409);
});
test('legacy registration-first app still works when explicitly enabled', async (t) => {
  const { post } = await setup(t, 'legacy');
  const reg = await post('/register', { name: 'Test User', phone: newPhone, age: 28 });
  assert.equal(reg.status, 201);
  const verify = await post('/verify-otp', { phone: newPhone, otp: '178697' });
  assert.equal(verify.status, 200);
  assert.ok(verify.body.token);
});
test('OTP-first rejects unverified registration; admin SMS login rejected', async (t) => {
  const { post } = await setup(t);
  assert.equal((await post('/register', { name: 'Bad attempt', phone: newPhone })).status, 401);
  await post('/send-otp', { phone: adminPhone });
  assert.equal((await post('/verify-otp', { phone: adminPhone, otp: '178697' })).status, 403);
});
test('missing or malformed OTP cannot consume challenge', async (t) => {
  const { post } = await setup(t);
  await post('/send-otp', { phone: existingPhone });
  assert.equal((await post('/verify-otp', { phone: existingPhone, otp: 'abcdef' })).status, 400);
  assert.equal((await post('/verify-otp', { phone: existingPhone, otp: '178697' })).status, 200);
});
