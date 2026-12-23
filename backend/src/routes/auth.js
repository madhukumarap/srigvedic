const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { normalizePhone } = require('../lib/phone');
const {
  secret,
  signAccess,
  signRegistration,
  decode,
  bearer,
  publicUser,
} = require('../lib/authTokens');
const { createAuthMiddleware } = require('../middleware/auth');
const otpService = require('../services/otp');
const { OtpError } = otpService;

const phoneSchema = z.preprocess(
  normalizePhone,
  z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
);
const otpSchema = z.preprocess(
  (v) => String(v ?? '').trim(),
  z.string().regex(/^\d{6}$/, 'OTP must be six digits'),
);
const sendSchema = z.object({ phone: phoneSchema });
const verifySchema = z.object({ phone: phoneSchema, otp: otpSchema });
const profileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  place: z.string().trim().max(200).optional().nullable(),
  age: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.coerce.number().int().min(1).max(120).optional(),
  ),
  email: z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.string().trim().email().max(254).optional(),
  ),
  phone: phoneSchema.optional(),
});
function createAuthRouter({ prisma, otp = otpService, env = process.env } = {}) {
  const router = express.Router();
  const db = () => prisma || require('../lib/prisma');
  const auth = createAuthMiddleware({ prisma, env });
  const legacy = () => env.AUTH_REGISTRATION_FLOW === 'legacy';
  const loginResponse = (user) => ({
    token: signAccess(user, env),
    user: publicUser(user),
    requiresProfile: false,
  });
  const wrap = (fn) => async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (e) {
      if (e instanceof OtpError) {
        if (e.retryAfterSeconds) res.set('Retry-After', String(e.retryAfterSeconds));
        return res
          .status(e.status)
          .json({
            message: e.message,
            code: e.code,
            ...(e.retryAfterSeconds ? { retryAfterSeconds: e.retryAfterSeconds } : {}),
          });
      }
      if (e instanceof z.ZodError)
        return res
          .status(400)
          .json({
            message: 'Validation failed',
            issues: e.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
          });
      if (e.code === 'P2002')
        return res.status(409).json({ message: 'Phone or email already registered. Please sign in.' });
      next(e);
    }
  };
  router.post(
    '/send-otp',
    wrap(async (req, res) => {
      const { phone } = sendSchema.parse(req.body);
      const result = await otp.sendOtp(phone);
      res.set('Cache-Control', 'no-store').json({ message: 'OTP sent', phone, ...result });
    }),
  );

  router.post(
    '/verify-otp',
    wrap(async (req, res) => {
      const { phone, otp: code } = verifySchema.parse(req.body);
      secret(env); // Fail on bad JWT configuration before consuming a valid OTP.
      if (!(await otp.verifyOtp(phone, code))) {
        return res
          .status(400)
          .json({ message: 'Invalid or expired OTP', code: 'OTP_INVALID_OR_EXPIRED' });
      }
      const user = await db().user.findUnique({ where: { phone } });
      if (user) {
        if (!user.isActive) return res.status(403).json({ message: 'Account is inactive' });
        // Password-based admin login is kept separate from customer SMS login.
        if (user.role !== 'CUSTOMER')
          return res.status(403).json({ message: 'Please use the admin sign-in' });
        return res.set('Cache-Control', 'no-store').json(loginResponse(user));
      }
      // A new phone receives a restricted, short-lived registration JWT, NOT an access JWT.
      return res.set('Cache-Control', 'no-store').json({
        message: 'OTP verified. Complete your profile.',
        code: 'REGISTRATION_REQUIRED',
        phone,
        requiresProfile: true,
        registrationToken: signRegistration(phone, env),
      });
    }),
  );

  async function finishRegistration(req, res) {
    let payload;
    try {
      payload = decode(bearer(req), env);
      if (payload.purpose !== 'registration' || !normalizePhone(payload.sub)) throw new Error();
    } catch {
      return res.status(401).json({ message: 'Valid registration token required. Verify OTP again.' });
    }
    const data = profileSchema.parse(req.body);
    const phone = normalizePhone(payload.sub);
    if (data.phone && data.phone !== phone)
      return res.status(403).json({ message: 'Phone does not match the verified number' });
    const existing = await db().user.findUnique({ where: { phone } });
    if (existing) return res.status(409).json({ message: 'Phone already registered. Please sign in.' });
    const { phone: _ignored, ...fields } = data;
    // Never accept role, isActive or passwordHash from a customer-supplied body.
    const user = await db().user.create({
      data: { ...fields, phone, email: fields.email || null, role: 'CUSTOMER' },
    });
    res
      .set('Cache-Control', 'no-store')
      .status(201)
      .json({ message: 'Registration complete', ...loginResponse(user) });
  }

  // Both verbs are supported because previous app versions use PATCH and POST.
  router.post('/profile', wrap(finishRegistration));
  router.patch('/profile', wrap(finishRegistration));

  router.post(
    '/register',
    wrap(async (req, res) => {
      // New OTP-first clients may use /register as an alias for /profile.
      if (bearer(req)) return finishRegistration(req, res);
      if (!legacy())
        return res
          .status(401)
          .json({
            message: 'Verify OTP first, then complete your profile with the registration token',
            code: 'REGISTRATION_TOKEN_REQUIRED',
          });
      // Explicit compatibility mode for the previously delivered mobile app (registration -> OTP).
      // This creates an account before proof of phone ownership, so OTP-first is recommended.
      const data = profileSchema.extend({ phone: phoneSchema }).parse(req.body);
      const existing = await db().user.findUnique({ where: { phone: data.phone } });
      if (existing) return res.status(409).json({ message: 'Phone already registered. Please login.' });
      const sent = await otp.sendOtp(data.phone);
      const user = await db().user.create({
        data: { ...data, email: data.email || null, role: 'CUSTOMER' },
      });
      return res
        .status(201)
        .json({ message: 'Registration saved. Verify OTP to continue.', userId: user.id, ...sent });
    }),
  );

  router.post(
    '/admin-login',
    wrap(async (req, res) => {
      const { email, password } = z
        .object({ email: z.string().trim().email(), password: z.string().min(8).max(256) })
        .parse(req.body);
      const user = await db().user.findUnique({ where: { email } });
      if (
        !user ||
        user.role === 'CUSTOMER' ||
        !user.isActive ||
        !user.passwordHash ||
        !(await bcrypt.compare(password, user.passwordHash))
      ) {
        return res.status(401).json({ message: 'Invalid credentials' });
      }
      res.set('Cache-Control', 'no-store').json(loginResponse(user));
    }),
  );
  router.get('/me', auth, (req, res) => res.set('Cache-Control', 'no-store').json({ user: req.user }));
  return router;
}

const router = createAuthRouter();
module.exports = router;
module.exports.createAuthRouter = createAuthRouter;
