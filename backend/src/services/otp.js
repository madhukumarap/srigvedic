const crypto = require("node:crypto");
const { normalizePhone } = require("../lib/phone");

const OTP_EXPIRY_SECONDS = 300;
const RESEND_SECONDS = 30;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;

class OtpError extends Error {
  constructor(status, code, message, retryAfterSeconds) {
    super(message);
    this.name = "OtpError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
const latestOrder = [{ createdAt: "desc" }, { id: "desc" }];

function getHash(phone, otp, env) {
  const key = env.OTP_HASH_SECRET || env.JWT_SECRET;
  if (!key || (env.NODE_ENV === "production" && Buffer.byteLength(key) < 32)) {
    throw new OtpError(503, "OTP_NOT_CONFIGURED", "OTP service is not configured");
  }
  return crypto.createHmac("sha256", key).update(`sgv:otp:v1:${phone}:${otp}`).digest("hex");
}
function safeEqual(left, right) {
  const a = Buffer.from(String(left)), b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function getMode(env) {
  if (env.OTP_DEV_MODE === "true") {
    if (env.NODE_ENV === "production") {
      throw new OtpError(503, "OTP_NOT_CONFIGURED", "Development OTP mode is disabled in production");
    }
    return "development";
  }
  if (env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID) return "msg91";
  throw new OtpError(503, "OTP_NOT_CONFIGURED", "OTP service is not configured");
}

// Dependencies are injectable so the entire OTP lifecycle can be tested without real SMS or a database.
function createOtpService({
  prisma,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  generateCode = () => String(crypto.randomInt(100000, 1000000)),
  logger = console
} = {}) {
  const db = () => prisma || require("../lib/prisma");
  async function sendOtp(rawPhone) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new OtpError(400, "INVALID_PHONE", "Enter a valid 10-digit Indian mobile number");
    const mode = getMode(env);
    // Validate hashing configuration before reserving a database record.
    getHash(phone, "000000", env);
    let issued;
    // Serialize the per-phone read/check/create. Retry Prisma's transaction conflict error.
    for (let retry = 0; retry < 3; retry++) {
      try {
        issued = await db().$transaction(async (tx) => {
          const at = now();
          const last = await tx.otpVerification.findFirst({ where: { phone }, orderBy: latestOrder });
          if (last) {
            const seconds = Math.ceil((last.createdAt.getTime() + RESEND_SECONDS * 1000 - at.getTime()) / 1000);
            if (seconds > 0) {
              throw new OtpError(429, "OTP_RESEND_WAIT", "Please wait before requesting another OTP", seconds);
            }
          }
          const count = await tx.otpVerification.count({ where: { phone, createdAt: { gte: new Date(at.getTime() - 3600000) } } });
          if (count >= MAX_SENDS_PER_HOUR) {
            throw new OtpError(429, "OTP_SEND_LIMIT", "Too many OTP requests. Please try again later", 3600);
          }
          let code, hash;
          // Avoid issuing the same code on two consecutive challenges, even by chance.
          for (let i = 0; i < 10; i++) {
            code = generateCode();
            if (!/^\d{6}$/.test(code)) throw new Error("OTP generator must return six digits");
            hash = getHash(phone, code, env);
            if (!last || !safeEqual(hash, last.hash)) break;
            if (i === 9) throw new Error("Could not generate a different OTP");
          }
          // Old challenges never become valid again after a resend.
          await tx.otpVerification.updateMany({
            where: { phone, verified: false, expiresAt: { gt: at } },
            data: { expiresAt: at }
          });
          const record = await tx.otpVerification.create({
            data: { phone, hash, createdAt: at, expiresAt: new Date(at.getTime() + OTP_EXPIRY_SECONDS * 1000) }
          });
          return { record, code };
        }, { isolationLevel: "Serializable" });
        break;
      } catch (e) {
        if (e.code === "P2034" && retry < 2) continue;
        throw e;
      }
    }
    try {
      if (mode === "development") {
        // Explicitly opted-in local development ONLY. Do not ship/log OTP in production.
        logger.info(`[DEV OTP] ***${phone.slice(-4)}: ${issued.code}`);
      } else {
        const country = String(env.MSG91_COUNTRY_CODE || "91");
        if (country !== "91") throw new OtpError(503, "OTP_NOT_CONFIGURED", "OTP service is configured for Indian mobile numbers");
        const url = new URL("https://control.msg91.com/api/v5/otp");
        url.search = new URLSearchParams({
          template_id: env.MSG91_TEMPLATE_ID,
          mobile: country + phone,
          otp: issued.code,
          otp_length: "6",
          otp_expiry: String(OTP_EXPIRY_SECONDS / 60),
          realTimeResponse: "1"
        }).toString();
        const response = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", authkey: env.MSG91_AUTH_KEY },
          body: JSON.stringify({}), // Custom template variables, if any, belong here.
          signal: AbortSignal.timeout(10000)
        });
        let result;
        try { result = await response.json(); } catch { result = null; }
        if (!response.ok || String(result?.type).toLowerCase() !== "success") {
          throw new OtpError(502, "OTP_DELIVERY_FAILED", "Unable to send OTP. Please try again later");
        }
      }
      return { expiresInSeconds: OTP_EXPIRY_SECONDS, resendAfterSeconds: RESEND_SECONDS };
    } catch (e) {
      // Do not accept a code whose delivery was rejected or could not be confirmed.
      await db().otpVerification.updateMany({ where: { id: issued.record.id, verified: false }, data: { expiresAt: now() } });
      logger.warn("[OTP] Delivery failed", { code: e instanceof OtpError ? e.code : "PROVIDER_UNAVAILABLE" });
      if (e instanceof OtpError) throw e;
      throw new OtpError(502, "OTP_DELIVERY_FAILED", "Unable to send OTP. Please try again later");
    }
  }

  async function verifyOtp(rawPhone, rawCode) {
    const phone = normalizePhone(rawPhone);
    const code = String(rawCode ?? "").trim();
    if (!phone || !/^\d{6}$/.test(code)) return false;

    // Select the latest record regardless of its verification/expiry state. Never fall back to
    // an older unverified row after a newer challenge was consumed or expired.
    const at = now();
    const row = await db().otpVerification.findFirst({ where: { phone }, orderBy: latestOrder });
    if (!row || row.verified || row.expiresAt <= at || row.attempts >= MAX_ATTEMPTS) return false;
    const hash = getHash(phone, code, env);
    const where = { id: row.id, phone, verified: false, expiresAt: { equals: row.expiresAt, gt: now() }, attempts: { lt: MAX_ATTEMPTS } };
    if (!safeEqual(row.hash, hash)) {
      await db().otpVerification.updateMany({ where, data: { attempts: { increment: 1 } } });
      return false;
    }
    // Atomic compare-and-set means simultaneous verify requests cannot reuse the same OTP.
    const result = await db().otpVerification.updateMany({
      where: { ...where, hash }, data: { verified: true }
    });
    return result.count === 1;
  }
  return { sendOtp, verifyOtp };
}

const service = createOtpService();
module.exports = { ...service, createOtpService, OtpError, OTP_EXPIRY_SECONDS, RESEND_SECONDS, MAX_ATTEMPTS, MAX_SENDS_PER_HOUR };
