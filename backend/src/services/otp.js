const crypto = require("node:crypto");
const { normalizePhone } = require("../lib/phone");

// ==========================================
// OTP Configuration
// ==========================================

const OTP_EXPIRY_SECONDS = 300;
const RESEND_SECONDS = 30;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;

const FAST2SMS_DEFAULT_URL =
  "https://www.fast2sms.com/dev/bulkV2";

// ==========================================
// Custom OTP Error
// ==========================================

class OtpError extends Error {
  constructor(status, code, message, retryAfterSeconds) {
    super(message);

    this.name = "OtpError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const latestOrder = [
  { createdAt: "desc" },
  { id: "desc" }
];

// ==========================================
// OTP Hashing
// ==========================================

function getHash(phone, otp, env) {
  const key = env.OTP_HASH_SECRET || env.JWT_SECRET;

  if (
    !key ||
    (
      env.NODE_ENV === "production" &&
      Buffer.byteLength(key) < 32
    )
  ) {
    throw new OtpError(
      503,
      "OTP_NOT_CONFIGURED",
      "OTP service is not configured"
    );
  }

  return crypto
    .createHmac("sha256", key)
    .update(`sgv:otp:v1:${phone}:${otp}`)
    .digest("hex");
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));

  return (
    a.length === b.length &&
    crypto.timingSafeEqual(a, b)
  );
}

// ==========================================
// OTP Provider Mode
// ==========================================

function getMode(env) {
  if (env.OTP_DEV_MODE === "true") {
    if (env.NODE_ENV === "production") {
      throw new OtpError(
        503,
        "OTP_NOT_CONFIGURED",
        "Development OTP mode is disabled in production"
      );
    }

    return "development";
  }

  if (
    env.FAST2SMS_API_KEY?.trim() &&
    env.FAST2SMS_TEMPLATE_ID?.trim()
  ) {
    return "fast2sms";
  }

  throw new OtpError(
    503,
    "OTP_NOT_CONFIGURED",
    "Fast2SMS service is not configured"
  );
}

// ==========================================
// Fast2SMS Integration
// ==========================================

async function sendFast2SMS({
  phone,
  otp,
  env,
  fetchImpl,
  logger
}) {
  const apiKey = env.FAST2SMS_API_KEY?.trim();

  const senderId =
    env.FAST2SMS_SENDER_ID || "SRIGVE";

  const templateId =
    env.FAST2SMS_TEMPLATE_ID?.trim();

  const route =
    env.FAST2SMS_ROUTE || "dlt";

  const countryCode =
    String(env.FAST2SMS_COUNTRY_CODE || "91");

  if (!apiKey || !templateId) {
    throw new OtpError(
      503,
      "OTP_NOT_CONFIGURED",
      "Fast2SMS API key or template ID is missing"
    );
  }

  if (countryCode !== "91") {
    throw new OtpError(
      503,
      "OTP_NOT_CONFIGURED",
      "OTP service is configured for Indian mobile numbers"
    );
  }

  // Same phone format as existing Python backend.
  const mobileNumber = countryCode + phone;

  const url = new URL(
    env.FAST2SMS_API_URL || FAST2SMS_DEFAULT_URL
  );

  // Fast2SMS DLT API query parameters.
  const params = new URLSearchParams({
    authorization: apiKey,
    route: route,
    sender_id: senderId,
    message: templateId,
    variables_values: String(otp),
    numbers: mobileNumber,
    flash: "0"
  });

  // Optional DLT Entity ID.
  if (env.FAST2SMS_ENTITY_ID?.trim()) {
    params.set(
      "entity_id",
      env.FAST2SMS_ENTITY_ID.trim()
    );
  }

  url.search = params.toString();

  console.log("[Fast2SMS] Sending OTP", {
    phone: `******${phone.slice(-4)}`,
    senderId,
    templateId,
    route
  });

  let response;

  try {
    response = await fetchImpl(url, {
      method: "GET",

      headers: {
        Accept: "application/json"
      },

      signal: AbortSignal.timeout(10000),

      redirect: "error"
    });
  } catch {
    console.log("[Fast2SMS] Connection failed");

    throw new OtpError(
      502,
      "OTP_DELIVERY_FAILED",
      "Unable to send OTP. Please try again later"
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    result = null;
  }

  // Fast2SMS returns:
  // {
  //   "return": true,
  //   "request_id": "...",
  //   "message": [...]
  // }

  if (!response.ok || result?.return !== true) {
    console.log("[Fast2SMS] SMS request rejected", {
      status: response.status,
      providerSuccess: result?.return === true
    });

    throw new OtpError(
      502,
      "OTP_DELIVERY_FAILED",
      "Unable to send OTP. Please try again later"
    );
  }

  console.log("[Fast2SMS] OTP request accepted", {
    phone: `******${phone.slice(-4)}`,
    requestId: result.request_id || null
  });

  return {
    success: true,
    requestId: result.request_id || null
  };
}

// ==========================================
// OTP Service
// ==========================================

function createOtpService({
  prisma,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  generateCode = () =>
    String(crypto.randomInt(100000, 1000000)),
  logger = console
} = {}) {

  const db = () =>
    prisma || require("../lib/prisma");

  // ========================================
  // Send OTP
  // ========================================

  async function sendOtp(rawPhone) {
    const phone = normalizePhone(rawPhone);

    if (!phone || !/^[6-9]\d{9}$/.test(phone)) {
      throw new OtpError(
        400,
        "INVALID_PHONE",
        "Enter a valid 10-digit Indian mobile number"
      );
    }

    const mode = getMode(env);

    // Validate hashing configuration.
    getHash(phone, "000000", env);

    let issued;

    // Retry transaction conflicts.
    for (let retry = 0; retry < 3; retry++) {
      try {
        issued = await db().$transaction(
          async (tx) => {

            const at = now();

            // Get the most recent OTP.
            const last =
              await tx.otpVerification.findFirst({
                where: { phone },
                orderBy: latestOrder
              });

            // Enforce resend cooldown.
            if (last) {
              const seconds = Math.ceil(
                (
                  last.createdAt.getTime() +
                  RESEND_SECONDS * 1000 -
                  at.getTime()
                ) / 1000
              );

              if (seconds > 0) {
                throw new OtpError(
                  429,
                  "OTP_RESEND_WAIT",
                  "Please wait before requesting another OTP",
                  seconds
                );
              }
            }

            // Maximum OTP requests per hour.
            const count =
              await tx.otpVerification.count({
                where: {
                  phone,
                  createdAt: {
                    gte: new Date(
                      at.getTime() - 3600000
                    )
                  }
                }
              });

            if (count >= MAX_SENDS_PER_HOUR) {
              throw new OtpError(
                429,
                "OTP_SEND_LIMIT",
                "Too many OTP requests. Please try again later",
                3600
              );
            }

            let code;
            let hash;

            // Generate a secure six-digit OTP.
            // Avoid consecutive duplicate codes.
            for (let i = 0; i < 10; i++) {
              code = generateCode();

              if (!/^\d{6}$/.test(code)) {
                throw new Error(
                  "OTP generator must return six digits"
                );
              }

              hash = getHash(phone, code, env);

              if (
                !last ||
                !safeEqual(hash, last.hash)
              ) {
                break;
              }

              if (i === 9) {
                throw new Error(
                  "Could not generate a different OTP"
                );
              }
            }

            // Invalidate previous OTP records.
            await tx.otpVerification.updateMany({
              where: {
                phone,
                verified: false,
                expiresAt: {
                  gt: at
                }
              },
              data: {
                expiresAt: at
              }
            });

            // Store only the OTP hash.
            const record =
              await tx.otpVerification.create({
                data: {
                  phone,
                  hash,
                  createdAt: at,
                  expiresAt: new Date(
                    at.getTime() +
                    OTP_EXPIRY_SECONDS * 1000
                  )
                }
              });

            return {
              record,
              code
            };
          },
          {
            isolationLevel: "Serializable"
          }
        );

        break;

      } catch (e) {
        if (
          e.code === "P2034" &&
          retry < 2
        ) {
          continue;
        }

        throw e;
      }
    }

    // ======================================
    // Deliver OTP
    // ======================================

    try {
      if (mode === "development") {

        // Development mode only.
        console.log(
          `[DEV OTP] ***${phone.slice(-4)}: ${issued.code}`
        );

      } else {

        // Production SMS using Fast2SMS.
        await sendFast2SMS({
          phone,
          otp: issued.code,
          env,
          fetchImpl,
          logger
        });

      }

      return {
        expiresInSeconds: OTP_EXPIRY_SECONDS,
        resendAfterSeconds: RESEND_SECONDS
      };

    } catch (e) {

      // Invalidate OTP if delivery fails.
      await db().otpVerification.updateMany({
        where: {
          id: issued.record.id,
          verified: false
        },
        data: {
          expiresAt: now()
        }
      });

      console.log("[OTP] Delivery failed", {
        code:
          e instanceof OtpError
            ? e.code
            : "PROVIDER_UNAVAILABLE"
      });

      if (e instanceof OtpError) {
        throw e;
      }

      throw new OtpError(
        502,
        "OTP_DELIVERY_FAILED",
        "Unable to send OTP. Please try again later"
      );
    }
  }

  // ========================================
  // Verify OTP
  // ========================================

  async function verifyOtp(rawPhone, rawCode) {
    const phone = normalizePhone(rawPhone);

    const code = String(rawCode ?? "").trim();

    if (
      !phone ||
      !/^[6-9]\d{9}$/.test(phone) ||
      !/^\d{6}$/.test(code)
    ) {
      return false;
    }

    const at = now();

    // Only verify the latest OTP record.
    const row =
      await db().otpVerification.findFirst({
        where: { phone },
        orderBy: latestOrder
      });

    // Reject expired, consumed or blocked OTP.
    if (
      !row ||
      row.verified ||
      row.expiresAt <= at ||
      row.attempts >= MAX_ATTEMPTS
    ) {
      return false;
    }

    const hash = getHash(phone, code, env);

    const where = {
      id: row.id,
      phone,
      verified: false,

      expiresAt: {
        equals: row.expiresAt,
        gt: now()
      },

      attempts: {
        lt: MAX_ATTEMPTS
      }
    };

    // Incorrect OTP.
    if (!safeEqual(row.hash, hash)) {

      await db().otpVerification.updateMany({
        where,

        data: {
          attempts: {
            increment: 1
          }
        }
      });

      return false;
    }

    // Atomic update prevents OTP reuse.
    const result =
      await db().otpVerification.updateMany({
        where: {
          ...where,
          hash
        },

        data: {
          verified: true
        }
      });

    return result.count === 1;
  }

  return {
    sendOtp,
    verifyOtp
  };
}

// ==========================================
// Export Service
// ==========================================

const service = createOtpService();

module.exports = {
  ...service,
  createOtpService,
  OtpError,
  OTP_EXPIRY_SECONDS,
  RESEND_SECONDS,
  MAX_ATTEMPTS,
  MAX_SENDS_PER_HOUR
};