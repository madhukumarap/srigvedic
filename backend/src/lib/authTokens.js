const jwt = require('jsonwebtoken');
const { normalizePhone } = require('./phone');

function secret(env = process.env) {
  if (!env.JWT_SECRET || (env.NODE_ENV === 'production' && Buffer.byteLength(env.JWT_SECRET) < 32)) {
    throw new Error('JWT_SECRET must be configured (at least 32 bytes in production)');
  }
  return env.JWT_SECRET;
}
function signAccess(user, env = process.env) {
  return jwt.sign({ sub: String(user.id), role: user.role, purpose: 'access' }, secret(env), {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN || '7d',
  });
}
function signRegistration(phone, env = process.env) {
  if (!normalizePhone(phone)) throw new Error('Invalid registration phone');
  return jwt.sign({ sub: normalizePhone(phone), purpose: 'registration' }, secret(env), {
    algorithm: 'HS256',
    expiresIn: '15m',
  });
}
function decode(token, env = process.env) {
  return jwt.verify(token, secret(env), { algorithms: ['HS256'] });
}
function bearer(req) {
  const value = req.get ? req.get('authorization') : req.headers?.authorization;
  const match = typeof value === 'string' && value.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : '';
}
function publicUser(user) {
  const { id, name, phone, email, place, age, role, isActive, createdAt, updatedAt } = user;
  return { id, name, phone, email, place, age, role, isActive, createdAt, updatedAt };
}
module.exports = { secret, signAccess, signRegistration, decode, bearer, publicUser };
