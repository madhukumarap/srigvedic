const { decode, bearer, publicUser } = require('../lib/authTokens');

function createAuthMiddleware({ prisma, env = process.env } = {}) {
  return async function auth(req, res, next) {
    const token = bearer(req);
    if (!token) return res.status(401).json({ message: 'Authentication required' });
    let payload;
    try {
      payload = decode(token, env);
      // Explicitly reject a registration JWT. Old access JWTs (no purpose) still work.
      if (
        !payload ||
        typeof payload !== 'object' ||
        (payload.purpose !== undefined && payload.purpose !== 'access') ||
        typeof payload.role !== 'string'
      )
        throw new Error();
      if (!/^\d+$/.test(String(payload.sub))) throw new Error();
      const id = Number(payload.sub);
      if (!Number.isSafeInteger(id) || id < 1) throw new Error();
      const db = prisma || require('../lib/prisma');
      const user = await db.user.findUnique({ where: { id } });
      if (!user || !user.isActive) return res.status(401).json({ message: 'Invalid account' });
      req.user = publicUser(user);
      next();
    } catch (e) {
      if (e.name === 'PrismaClientInitializationError' || e.name === 'PrismaClientKnownRequestError')
        return next(e);
      return res.status(401).json({ message: 'Invalid or expired token' });
    }
  };
}
const auth = createAuthMiddleware();
const allow =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role))
      return res.status(403).json({ message: 'Forbidden' });
    next();
  };
module.exports = { auth, allow, createAuthMiddleware };
