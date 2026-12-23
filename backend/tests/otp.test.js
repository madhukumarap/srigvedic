const test = require('node:test');
const assert = require('node:assert/strict');
const { createOtpService } = require('../src/services/otp');
const { normalizePhone } = require('../src/lib/phone');

function fixture({ env: overrides = {}, fetchImpl } = {}) {
  let current = new Date('2026-12-17T10:00:00.000Z');
  let id = 0,
    code = 178690;
  const rows = [],
    logs = [];
  function matches(row, where) {
    return Object.entries(where || {}).every(([key, value]) => {
      const actual = row[key];
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        return Object.entries(value).every(([op, expected]) => {
          if (op === 'gt') return actual > expected;
          if (op === 'gte') return actual >= expected;
          if (op === 'lt') return actual < expected;
          if (op === 'equals') return +actual === +expected;
          throw new Error(`Unsupported mock operator ${op}`);
        });
      }
      return actual === value;
    });
  }
  const otpVerification = {
    async findFirst({ where }) {
      return rows
        .filter((r) => matches(r, where))
        .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)[0]
        ? {
            ...rows
              .filter((r) => matches(r, where))
              .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)[0],
          }
        : null;
    },
    async count({ where }) {
      return rows.filter((r) => matches(r, where)).length;
    },
    async create({ data }) {
      const row = { id: ++id, verified: false, attempts: 0, ...data };
      rows.push(row);
      return { ...row };
    },
    async updateMany({ where, data }) {
      const found = rows.filter((r) => matches(r, where));
      for (const row of found) {
        for (const [key, val] of Object.entries(data))
          row[key] =
            val && typeof val === 'object' && 'increment' in val ? row[key] + val.increment : val;
      }
      return { count: found.length };
    },
  };
  let queue = Promise.resolve();
  const prisma = {
    otpVerification,
    $transaction: (fn) => {
      const task = queue.then(() => fn({ otpVerification }));
      queue = task.catch(() => {});
      return task;
    },
  };
  const env = {
    JWT_SECRET: 'test-only-secret-0123456789-123456',
    OTP_DEV_MODE: 'true',
    NODE_ENV: 'test',
    ...overrides,
  };
  const service = createOtpService({
    prisma,
    env,
    fetchImpl,
    now: () => new Date(current),
    generateCode: () => String(++code),
    logger: { info: (line) => logs.push(line), warn: () => {} },
  });
  return {
    ...service,
    rows,
    logs,
    prisma,
    advance(seconds) {
      current = new Date(current.getTime() + seconds * 1000);
    },
    lastCode() {
      return String(code);
    },
  };
}
const phone = '9876543210';
test('normalization consistently accepts Indian 10-digit, +91 and 91 numbers', () => {
  for (const input of [phone, '+91 98765-43210', '919876543210', Number(phone)])
    assert.equal(normalizePhone(input), phone);
  assert.equal(normalizePhone('+12125551234'), '');
});
test('development sends a fresh OTP and verifies exactly once', async () => {
  const f = fixture();
  const sent = await f.sendOtp('+91 ' + phone);
  assert.deepEqual(sent, { expiresInSeconds: 300, resendAfterSeconds: 30 });
  assert.match(f.logs[0], /DEV OTP/);
  assert.equal(f.rows[0].phone, phone);
  assert.equal(f.rows[0].hash.length, 64);
  assert.notEqual(f.rows[0].hash, f.lastCode());
  assert.equal(await f.verifyOtp(phone, f.lastCode()), true);
  assert.equal(await f.verifyOtp(phone, f.lastCode()), false);
});
test('reject invalid, expired and absent OTP', async () => {
  const f = fixture();
  assert.equal(await f.verifyOtp(phone, '123456'), false);
  await f.sendOtp(phone);
  assert.equal(await f.verifyOtp(phone, '000000'), false);
  assert.equal(f.rows[0].attempts, 1);
  f.advance(300);
  assert.equal(await f.verifyOtp(phone, f.lastCode()), false);
});
test('five wrong attempts lock the challenge', async () => {
  const f = fixture();
  await f.sendOtp(phone);
  for (let i = 0; i < 5; i++) assert.equal(await f.verifyOtp(phone, '000000'), false);
  assert.equal(await f.verifyOtp(phone, f.lastCode()), false);
  assert.equal(f.rows[0].attempts, 5);
});
test('resend cooldown and previous OTP invalidation; no fallback after consumption', async () => {
  const f = fixture();
  await f.sendOtp(phone);
  const original = f.lastCode();
  await assert.rejects(f.sendOtp(phone), (e) => e.status === 429 && e.retryAfterSeconds === 30);
  f.advance(30);
  await f.sendOtp(phone);
  const newest = f.lastCode();
  assert.equal(await f.verifyOtp(phone, original), false);
  assert.equal(await f.verifyOtp(phone, newest), true);
  assert.equal(await f.verifyOtp(phone, original), false);
});
test('reject more than five sends per hour for one phone', async () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) {
    await f.sendOtp(phone);
    f.advance(31);
  }
  await assert.rejects(f.sendOtp(phone), (e) => e.code === 'OTP_SEND_LIMIT');
});
test('simultaneous verify calls consume just one challenge', async () => {
  const f = fixture();
  await f.sendOtp(phone);
  const results = await Promise.all([
    f.verifyOtp(phone, f.lastCode()),
    f.verifyOtp(phone, f.lastCode()),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
});
test('Fast2SMS sends the configured DLT variables', async () => {
  let captured;
  const f = fixture({
    env: { OTP_DEV_MODE: 'false', FAST2SMS_API_KEY: 'fake-key', FAST2SMS_TEMPLATE_ID: 'fake-template' },
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, json: async () => ({ return: true }) };
    },
  });
  await f.sendOtp(phone);
  assert.equal(captured.url.searchParams.get('variables_values'), f.lastCode());
  assert.equal(captured.url.searchParams.get('numbers'), '91' + phone);
  assert.equal(captured.url.searchParams.get('message'), 'fake-template');
  assert.equal(captured.url.searchParams.get('authorization'), 'fake-key');
  assert.equal(await f.verifyOtp(phone, f.lastCode()), true);
});
test('Fast2SMS HTTP 200 with error body cannot leave a valid OTP', async () => {
  const f = fixture({
    env: { OTP_DEV_MODE: 'false', FAST2SMS_API_KEY: 'fake-key', FAST2SMS_TEMPLATE_ID: 'fake-template' },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ return: false, message: 'invalid template' }),
    }),
  });
  await assert.rejects(f.sendOtp(phone), (e) => e.code === 'OTP_DELIVERY_FAILED');
  assert.equal(await f.verifyOtp(phone, f.lastCode()), false);
});
test('development mode is refused in production', async () => {
  const f = fixture({ env: { NODE_ENV: 'production' } });
  await assert.rejects(f.sendOtp(phone), (e) => e.code === 'OTP_NOT_CONFIGURED');
  assert.equal(f.rows.length, 0);
});
