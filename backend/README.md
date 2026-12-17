# Sri G Vedic — OTP/authentication backend update

## Scope / important compatibility note

The starting source is the seven JavaScript files in the originally uploaded `src-backend.zip`, not a live copy of your current Windows repository. Your newer local backend may have additional catalog routes and Prisma schema fixes. For that reason, **apply the five authentication files below to your existing project first**. Do not overwrite newer catalog, admin or payment routes unnecessarily.

This archive contains the full supplied backend source with updated authentication, optional updated server setup, dependency manifest/lockfile, environment template, automated tests and a Postman collection. The original upload did not include your actual `prisma/schema.prisma`, database migrations or .env. **Keep those files from your existing backend**; this is not a new standalone database or migration. No schema changes are required by the OTP update if your existing OtpVerification fields match the original code.

The supplied baseline payment routes are preserved, not hardened. Keep mobile payment disabled until independent server-side ownership, amount and duplicate-payment safeguards are implemented. Likewise, unrelated catalog/booking routes are not revalidated against your latest schema.

## 1. Install the OTP fix into your existing backend (recommended)

Unzip the archive, then open PowerShell. From your current backend project:

```powershell
cd D:\astro\SriGVedic\backend
# Back up your current source first.
Copy-Item .\src .\src-before-otp-fix -Recurse
```

Copy these **five files** from the extracted updated project into the matching locations under your existing backend:

- `src/lib/phone.js` (new)
- `src/lib/authTokens.js` (new)
- `src/services/otp.js` (replace)
- `src/routes/auth.js` (replace)
- `src/middleware/auth.js` (replace)

The auth router remains mounted at `/api/v1/auth` by your existing routes/index.js. Existing middleware exports `auth` and `allow` are retained. You can optionally merge the included src/server.js changes (rate limits and safe error handling) and the small user-response sanitization changes in src/routes/index.js. The included index.js is based on your older upload; **retain your latest index.js** if you have since updated publication, community event, or other catalog models. In particular, ensure raw user records/password hashes are not returned by your newer profile/admin endpoints.

Use your existing package.json when applying the five-file patch. Dependencies used by these files are already required by the original backend: Express, bcryptjs, jsonwebtoken, Zod and Prisma Client. If missing:

```powershell
npm install bcryptjs jsonwebtoken zod@3
```

The update targets Node 20+. If you want to use the complete archive as a replacement project, copy your original Prisma schema, migrations and private .env into it, then run `npm ci`, `npx prisma generate`, `npm test`, and `npm start`. **Do not run prisma migrate reset or db push --force-reset.** No database deletion is needed. If the existing backend uses different versions of Prisma or Node, prefer the five-file patch and your existing dependencies.

## 2. Set environment variables

Add the new settings to your existing .env; retain DATABASE_URL and all actual credentials. Do not overwrite your database URL with the example.

For local development without SMS:

```env
NODE_ENV=development
PORT=4000
OTP_DEV_MODE=true
AUTH_REGISTRATION_FLOW=legacy
```

Use `legacy` for the mobile app from the prior complete mobile archive (its Register screen calls /auth/register before /auth/verify-otp). Use `otp-first` for the newer phone-first UI that supports `requiresProfile/registrationToken`. OTP-first is recommended because it proves ownership before creating the user. Legacy registration creates a profile before verifying phone ownership, just like the originally uploaded backend, so use it only for compatibility and migrate the mobile UI to OTP-first when possible.

Set both JWT_SECRET and OTP_HASH_SECRET to independent random secrets. Generate a new random secret locally:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

If you already use JWT_SECRET, keep its value to preserve existing access sessions. Generate a separate value for OTP_HASH_SECRET. In production use strong secrets of at least 32 bytes. If OTP_HASH_SECRET is absent, the service uses JWT_SECRET as a compatibility fallback. Changing either relevant OTP hashing key invalidates previously issued codes; send a new OTP after deployment. DO NOT paste secret values into chats or mobile apps.

For real SMS:

```env
OTP_DEV_MODE=false
MSG91_AUTH_KEY=your_actual_server_side_key
MSG91_TEMPLATE_ID=your_actual_otp_template_id
MSG91_COUNTRY_CODE=91
```

The template must be configured for the MSG91 OTP API, including the provider's OTP placeholder. Development mode intentionally does not send an SMS; it prints the randomly generated code to the local server console with a masked phone number. Production refuses development OTP mode. Do not use a fixed/default OTP or log OTP values in production.

## 3. Reproduce and test the original issue

Restart your backend after updating .env. Use the fresh OTP returned by the same running backend/database's send operation. Codes issued before this update cannot be verified by the new HMAC format.

PowerShell:

```powershell
$base = 'http://localhost:4000/api/v1'
$phone = Read-Host 'Indian mobile number (10 digits)'
Invoke-RestMethod -Method POST -Uri "$base/auth/send-otp" -ContentType 'application/json' -Body (@{phone=$phone} | ConvertTo-Json)
# Read fresh OTP from backend terminal (dev mode) or received SMS.
$otp = Read-Host 'Latest OTP'
$auth = Invoke-RestMethod -Method POST -Uri "$base/auth/verify-otp" -ContentType 'application/json' -Body (@{phone=$phone; otp=$otp} | ConvertTo-Json)
# Do not print or share real JWTs.
$auth.requiresProfile
```

Use the appropriate registration flow below. The same challenge can be verified only once. Calling verify twice (for example both Postman and mobile) is expected to reject the second request. A resend waits 30 seconds, invalidates older OTPs and generates a new one. Expiry is five minutes; five wrong guesses lock that challenge; at most five sends per phone per rolling hour. All verification failures produce an intentionally generic 400 message.

## 4. Endpoints / expected responses

Every response uses canonical ten-digit phone normalization; +91/91 prefixes and common spacing are accepted.

### POST /api/v1/auth/send-otp

```json
{"phone":"9876543210"}
```

Example 200 response (OTP is NOT included):

```json
{"message":"OTP sent","phone":"9876543210","expiresInSeconds":300,"resendAfterSeconds":30}
```

### POST /api/v1/auth/verify-otp

```json
{"phone":"9876543210","otp":"123456"}
```

The OTP in this JSON is illustrative; replace it with the latest generated six-digit code.

Existing active customer: HTTP 200 with `token`, sanitized `user`, `requiresProfile:false`. Use the access token in protected APIs.

New phone in OTP-first mode: HTTP 200:

```json
{
  "message":"OTP verified. Complete your profile.",
  "phone":"9876543210",
  "requiresProfile":true,
  "registrationToken":"<signed-short-lived-registration-token>"
}
```

This is **not** an access JWT. The client must retain it temporarily and collect profile details, then call /auth/profile. Do not sign the user into Main until profile completion returns an access token. Do not send the OTP again to /verify-otp to create the user after verification succeeded.

### PATCH or POST /api/v1/auth/profile

`Authorization: Bearer <registrationToken>`

```json
{"name":"Example User","place":"Bengaluru","age":28,"email":"example@example.com"}
```

The verified phone is derived from the signed registration token. If the client submits a phone it must match that token. Place, age, email are optional. The response is HTTP 201 with `token`, sanitized `user`, `requiresProfile:false`. Store this access token in SecureStore. An already registered phone returns 409 and cannot be signed in by reusing a registration token. If the token expires after 15 minutes, start a new OTP challenge.

### POST /api/v1/auth/register

**OTP-first:** supply the registration JWT as Bearer; behaves like profile completion. Without a registration token returns 401.

**Legacy mode only:** send profile including phone first. Returns 201 with userId and OTP expiry/resend time after issuing an OTP; verify that OTP to obtain the access token. A new phone verified in legacy mode without first calling register returns HTTP 404 and REGISTRATION_REQUIRED; switch to Register to create an account and request a fresh OTP.

### GET /api/v1/auth/me

`Authorization: Bearer <access token>`

Returns `{"user": {...}}`. A registration token cannot access this or other protected APIs. Existing access JWTs without a purpose claim are accepted if signed with the existing secret, with a numeric user ID and role. Disabled accounts cannot sign in; admin accounts use the existing admin-login password route.

Profile and catalog endpoints from the original backend remain. The included full-copy index.js also avoids returning passwordHash in /users/profile and /admin/users; apply those small changes separately to your latest index.js if necessary.

## 5. Why the old implementation failed

The originally uploaded otp.js generated a local OTP/hash and put the custom OTP and template/mobile parameters in a JSON request body. MSG91's SendOTP API specifies that these values are query parameters, with authkey in the header. It also documents success via the response type, so HTTP 200 alone is insufficient.

Provider documentation:
https://docs.msg91.com/en/otp/sendotp

The new code uses a single source of truth: it generates the local six-digit value, hashes it using keyed HMAC-SHA256, sends exactly that value as the provider's custom OTP, and verifies against the newest record from the same local Prisma database. It validates MSG91's response, expires failed delivery records, normalizes the phone for both routes, and uses a conditional atomic update to consume a challenge. Old SHA256-only records do not authenticate after the change. This fixes the observed bug in the original implementation, but we cannot establish the exact cause of your particular failed request without live backend/MSG91/database records.

## 6. Prisma compatibility checks

Your original code references these OtpVerification fields:
- id, phone, hash, expiresAt, createdAt, attempts, verified
- defaults for attempts (0) and verified (false)
- phone stores exactly ten canonical digits
- hash must allow at least 64 hex characters

Use your existing MySQL Prisma schema. A reference fragment is included in `schema-reference/otp-model.prisma.txt` for comparison only; it is not a complete schema, migration or instruction to recreate the model. The update uses a Serializable transaction and Prisma updateMany so concurrent challenges are handled consistently. A phone/createdAt index is advisable for performance, but inspect your existing indexes and migration procedures first. If older user records store +91 prefixes, reconcile them carefully using a duplicate check before normalizing existing rows. Do not automatically merge or delete accounts.

## 7. Automated tests

```powershell
npm test
```

Tests cover API responses via a local Express server with a fake Prisma user model; OTP service behavior with mocked Prisma and SMS; normalization, replays, expiry, attempt/send limits, resend, production dev mode, MSG91 HTTP 200 application errors, OTP-first and legacy registrations.

JavaScript source passed `node --check` and all 15 tests passed in the development workspace. A real Prisma/MySQL schema and valid SMS-provider credentials were not provided, so live database and SMS integration must be tested in your own backend.

## 8. Troubleshooting

- Invalid or expired OTP: send a new OTP, use the newest code within 5 minutes, do not verify it twice, and verify on the same API/database that issued it.
- 429: wait for Retry-After. Development console prints a code only when send succeeds.
- 502: MSG91 did not confirm delivery. Verify the provider's API credentials, matching OTP template and SMS logs.
- 503: OTP/JWT configuration is missing or unsafe. Confirm env vars and restart.
- 401 REGISTRATION_TOKEN_REQUIRED when mobile calls /register first: the earlier mobile archive expects legacy mode. Set AUTH_REGISTRATION_FLOW=legacy and restart, or update the mobile to the recommended OTP-first sequence.
- 200 requiresProfile=true with no token: correct OTP-first behavior for an unknown number. Call /auth/profile with the registration token to complete sign-up; then save the access token.
- 403: inactive account or admin attempting customer SMS login.

Never disable actual OTP validation to make the UI pass.
