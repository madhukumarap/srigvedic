require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { secret } = require('./lib/authTokens');
const routes = require('./routes');
const app = express();
secret(); // Validate JWT signing config at startup.
if (process.env.NODE_ENV === 'production' && process.env.OTP_DEV_MODE === 'true') {
  throw new Error('OTP_DEV_MODE cannot be enabled in production');
}
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',').map((s) => s.trim()) || true }));
app.use(
  express.json({
    limit: '1mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  }),
);
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please try again later', code: 'RATE_LIMITED' },
});
for (const route of ['send-otp', 'verify-otp', 'register', 'profile', 'admin-login']) {
  app.use('/api/v1/auth/' + route, authLimiter);
}
app.get(['/health', '/api/v1/health'], (req, res) =>
  res.json({ status: 'ok', service: 'sri-g-vedic-api' }),
);
app.use('/api/v1', routes);
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  // Prisma stack traces and request bodies may contain private data. Log classification only.

  const status =
    err.httpStatus ||
    (err.name === 'ZodError' || err.type === 'entity.parse.failed'
      ? 400
      : ['P2002', 'P2034'].includes(err.code)
        ? 409
        : err.code === 'P2025'
          ? 404
          : 500);
  if (status >= 500) console.error('[API ERROR]', { name: err.name, code: err.code });
  res.status(status).json({
    message: err.httpStatus
      ? err.message
      : status === 404
        ? 'Record not found'
        : status === 400
          ? 'Validation failed'
          : status === 409
            ? 'Conflict. Please refresh and try again.'
            : 'Internal server error',
  });
});
const port = process.env.PORT || 4000;
if (require.main === module) {
  const check = () =>
    require('./services/shopPayments')
      .sweep(require('./lib/prisma'))
      .catch(() => console.warn('[commerce] Check the database and commerce migration.'));
  setInterval(check, 60000).unref();
  void check();
  app.listen(port, '0.0.0.0', () => console.log(`Sri G Vedic API listening on ${port}`));
}
module.exports = app;
