# Sri G Vedic — Full-stack application

Monorepo containing:
- `mobile-app`: Expo React Native Android/iOS customer app, Kannada/English toggle, splash, OTP flow, catalogue, bookings and profile.
- `backend`: Express + Prisma + MySQL API, MSG91 OTP adapter, Razorpay order/payment integration, RBAC and module APIs.
- `admin-dashboard`: React + Vite administration dashboard.
- `documentation`: architecture, API, database and deployment notes.

## Prerequisites
Node.js 20 LTS or 22, npm, MySQL 8+, Android Studio/Android SDK for local Android builds.

## Quick start
1. Create a MySQL database: `CREATE DATABASE sri_g_vedic CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
2. Copy `backend/.env.example` to `backend/.env` and configure it.
3. Install and migrate backend:
   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma migrate dev --name init
   npm run seed
   npm run dev
   ```
4. Start mobile:
   ```bash
   cd mobile-app
   cp .env.example .env
   npm install
   npx expo start
   cd mobile-app
npm install
npx expo prebuild --platform android
npx expo run:android
   ```
   Set `EXPO_PUBLIC_API_URL` to your machine's LAN IP for a physical Android phone. Android emulator uses `http://10.0.2.2:4000/api/v1`.
5. Start admin:
   ```bash
   cd admin-dashboard
   cp .env.example .env
   npm install
   npm run dev
   ```

## First admin
The seed script creates an admin user using `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. Set these before running `npm run seed`. The initial admin login uses email/password at `/api/v1/auth/admin-login`.

## Android native project
This is an Expo-managed project. Generate the native Android project and Gradle files with:
```bash
cd mobile-app
npx expo prebuild --platform android
npx expo run:android
```
This creates `mobile-app/android/`. Commit the generated directory if your team wants to maintain native Android changes. App icon, splash logo and devotional images are replaceable under `mobile-app/assets/`.

## Important production checklist
- Configure real MSG91 template/auth key and sender ID. OTP is not sent if MSG91 credentials are absent; development mode logs OTP only when `OTP_DEV_MODE=true`.
- Configure Razorpay keys and webhook secret. Verify payment signatures server-side. Configure webhook URL `/api/v1/payments/webhook`.
- Replace placeholder images/assets and review Kannada translations.
- Configure HTTPS, CORS allowlist, secure secrets, backups, rate limits, monitoring and privacy/terms.
- Astrology/Kundali calculations and Panchanga values are content/data integrations, not fabricated calculations. Admin can maintain these records; connect a verified Panchanga/astrology provider if automated calculations are required.
- Inventory, booking availability and payment settlement require operational policies and testing before real customer transactions.

This is a runnable implementation foundation, not a certification of production readiness. Test all payment, OTP, tax, privacy and booking rules with the business before launch.
