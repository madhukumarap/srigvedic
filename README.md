# Sri G Vedic · Shop payments and delivery

This package contains the Express backend, customer app and React admin dashboard. The three uploaded source folders match the corresponding folders in SriGVedic-Booking-v3.zip byte for byte before these changes. That matching project supplied the missing manifests, SDK 58 configuration, test fixtures and Prisma development schema.

**Use the upgrade steps for an existing installation.** The included backend/prisma/schema.prisma is an example for an empty development database. Keep your deployed schema, migrations, API keys, app identifiers, signing files, uploads and .env files. No live keys are bundled.

## 1. Upgrade an existing project

Use Node.js 22.13+ or 24, npm and the project's Prisma 6 tooling. Start from a backed-up working tree and a backup of MySQL. Unzip this package in a separate directory. From the extracted folder, run the following against your local project root.

```powershell
node apply-update.cjs "D:\astro\SriGVedic"
node apply-update.cjs "D:\astro\SriGVedic" --apply
```

The first command previews the file list. The second backs up changed files under .before-shop-<time> and replaces those source and support files. Check for local edits made after the uploads before applying. The tool merges one plugin into mobile-app/app.json and leaves package files, installed schema, secrets, database and running services alone. Keep backups outside version control. To update only one app, add --only=backend, --only=mobile-app or --only=admin-dashboard. The target is always the parent of those folders. Deploy your updated working tree through your normal workflow.

If your layout differs, use the file list in apply-update.cjs to merge manually. For a custom Expo config, include ./plugins/withRazorpayAndroid.js in the plugins array and keep your application ID. The supplied mobile lock pins react-native-razorpay 2.3.1. Existing installs need this dependency and the regular project dependencies.

### Existing MySQL database

Run once from the **updated existing backend** with the correct DATABASE_URL. Use staging first. These commands require the Prisma CLI from devDependencies.

```bash
npm ci --include=dev
node scripts/install-sgv-schema.js --commerce-only
npx prisma validate
npx prisma db execute --file prisma/add-commerce.sql --schema prisma/schema.prisma
npx prisma generate
```

The installer backs up the existing schema and appends SgvCommerce once. The SQL only creates this new table. It leaves SgvShopOrder, Payment and all old rows intact. If you manage the database with Prisma Migrate, use the SQL as a reviewed migration in your normal migration pipeline instead of db execute. Keep the migration history consistent. Never use reset or push the development schema to an existing database. If you already have an unrelated SgvCommerce table, compare it with commerce-extension.prisma before proceeding.

### Empty development database only

For a separate development installation, work directly in this package. Copy each .env.example to .env, fill in the values and point DATABASE_URL at an **empty** MySQL database. Set JWT_SECRET and OTP_HASH_SECRET to separate long random values.

```bash
cd backend
npm ci --include=dev
npx prisma db push
npx prisma generate
npm start
```

For an isolated UI demo, npm run demo uses local SQLite and simulated accounts. It disables both payment and shipping credentials. Use the automated commerce tests below to exercise simulated providers.

## 2. Connect Razorpay and Shiprocket

Keep these values in backend/.env. Reuse your current RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET. Your Razorpay dashboard webhook signing secret is a separate value. Generate independent random values for that secret and the Shiprocket token, for example with openssl rand -hex 32 twice.

```dotenv
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
SHOP_HOLD_MINUTES=30
SHIPROCKET_ENABLED=false
SHIPROCKET_EMAIL=
SHIPROCKET_PASSWORD=
SHIPROCKET_PICKUP_LOCATION=
SHIPROCKET_PICKUP_PINCODE=
SHIPROCKET_WEBHOOK_TOKEN=
```

- Enable automatic capture in Razorpay. Register the HTTPS payments webhook in the same mode as your key pair. Subscribe to payment.authorized, payment.captured, order.paid, payment.failed and refund.processed. Use the exact same webhook secret as the server. If you already registered the existing booking webhook, update its subscriptions.
- Create a Shiprocket **API user** with access to courier serviceability, orders, shipments, AWBs, pickup, label and tracking. Use that API user's credentials, your exact registered pickup location name and its six-digit PIN. Choose the x-api-key token option for the tracking webhook. Configure SHIPROCKET_ENABLED=true only when you intend to use your Shiprocket account. Test-mode Razorpay orders are blocked from booking shipments. COD orders can create real shipments when shipping is enabled.
- In production set NODE_ENV=production, OTP_DEV_MODE=false, a JWT_SECRET of at least 32 bytes and CORS_ORIGIN to your dashboard origin, for example https://server.astropandith.com. Keep your working SMS setup. Never put backend secrets in VITE_ or EXPO_PUBLIC_ variables.

### Public HTTPS routes

These examples assume the existing Nginx /srigvedicapi/ proxy forwards to port 4000 with that prefix removed. Check the actual server before registering callbacks. The handler must receive the original JSON and signature headers without redirects.

| Purpose | Public URL |
|---|---|
| API health | https://server.astropandith.com/srigvedicapi/api/v1/health |
| Razorpay webhook | https://server.astropandith.com/srigvedicapi/api/v1/payments/webhook |
| Shiprocket tracking | https://server.astropandith.com/delivery-events |

The short delivery URL avoids Shiprocket's restricted URL keywords. Add this location inside your existing HTTPS server block, then run sudo nginx -t and reload Nginx if valid. The default API route is POST /api/v1/shipping/events. If you prefer a different public URL, proxy it to the same handler.

```nginx
location = /delivery-events {
    proxy_pass http://127.0.0.1:4000/api/v1/shipping/events;
    proxy_set_header Host $host;
    proxy_set_header X-Api-Key $http_x_api_key;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

A signed Razorpay event or a request with the correct Shiprocket token should receive HTTP 200. Shiprocket's dummy AWB 123456 is acknowledged and ignored. Unsigned requests are rejected. Registering a webhook can replace an existing account callback, so preserve any other consumers you use.

For your existing PM2 deployment, restart after the schema, code and environment are ready. Use the same OS account that owns the process.

```bash
pm2 restart srigvedic-backend --update-env
curl -fsS http://127.0.0.1:4000/api/v1/health
pm2 logs srigvedic-backend --lines 60
```

## 3. Build the apps

In mobile-app/.env, set the public API base and product flags. Booking payments keep their independent flag.

```dotenv
EXPO_PUBLIC_API_URL=https://server.astropandith.com/srigvedicapi/api/v1
EXPO_PUBLIC_ENABLE_SHOP_PAYMENTS=true
EXPO_PUBLIC_SHOP_BROWSER_CHECKOUT=false
```

From mobile-app, run npm ci. For Expo Go use npx expo start --clear. When the native module is unavailable the OS browser opens a short-lived Razorpay Standard Checkout page. Return to My orders afterward. The page is served by this backend and must be reachable from the phone. Use your approved Razorpay website domain. To force this flow on a native build set EXPO_PUBLIC_SHOP_BROWSER_CHECKOUT=true.

For in-app Android checkout, run npx expo prebuild --platform android followed by npx expo run:android --device. Keep any existing native edits in version control before prebuild. For iOS use a Mac with Xcode and CocoaPods, npx expo prebuild --platform ios and npx expo run:ios --device. Rebuild native apps after adding or changing a native module. Use HTTPS for release builds. On a LAN, use the computer's reachable address on the phone, never the phone's localhost.

In admin-dashboard/.env set VITE_API_URL to the same /api/v1 base and VITE_ADMIN_UPDATE_METHOD=PATCH. Run npm ci and npm run build from admin-dashboard. Serve the contents of dist at the existing /admin-dashboard/ route with SPA fallback. For development use npm run dev.

## 4. Operate the shop

1. A signed-in customer adds products, enters an Indian delivery address, selects Razorpay or COD and confirms. Stock and prices come from the database. Totals are product prices times quantity. No new shipping fee, COD fee or tax line is added to the customer total. The merchant pays the courier rate.
2. The app saves one idempotent shop order. The server signs and checks the checkout flow, verifies the provider payment amount and only releases prepaid orders after capture. A cancelled browser or native checkout remains in My orders for retry. If money was debited, use Check payment status before attempting payment again.
3. In **Commerce → Shop orders**, open the eye icon for the order. Super and store admins can ship. Finance admins can inspect and reconcile payments. Older free-text COD orders retain manual fulfilment. The legacy Orders section and booking payment records are separate.
4. Measure the packed parcel in centimetres and kilograms. Compare rates, choose the courier and create the shipment. **Assign AWB can debit the Shiprocket wallet. Request pickup books a real courier visit.** Confirm each step, generate the shipping label and print it. Enter the e-way bill number when requested. A failed or uncertain assignment should be checked with Check shipment and the provider dashboard before retrying.
5. Open My orders to see the courier, AWB, ETA and latest scan history. Tracking reflects carrier events, including out for delivery, delivered and return-to-origin. It does not provide GPS location. Webhooks update the database. While open, the mobile screen refreshes every 60 seconds and the admin dialog every 30 seconds. Server-side polling is throttled to one check per AWB per 45 seconds. No courier scan is available until the carrier reports one.
6. Unpaid orders normally expire after 30 minutes. The running API checks due reservations every minute. An unavailable payment provider delays stock release. Authorised payments await reconciliation. Late captures after cancellation and partial refunds require manual review. Refunds are initiated in Razorpay. A verified full refund before shipping releases stock once. Handle shipment cancellations, returns, damaged parcels and any post-dispatch refunds in the provider dashboards and reconcile inventory manually.

## 5. Verification

Run from backend after installing dependencies.

```bash
npm test
npm run test:workflow
npm run test:commerce
```

The commerce suite uses real Express HTTP routes, an isolated SQLite Prisma client and simulated Razorpay and Shiprocket responses. It covers retry safety, access controls, price validation, signature checks, payment reconciliation, stock changes, COD, courier operations and tracking. One simulated provider outage intentionally logs a retry.

Run from admin-dashboard with Chromium installed. Set CHROMIUM_PATH to your executable when needed.

```bash
npm run build
npm test
npm run test:e2e
node scripts/checkout-smoke.mjs
```

Run from mobile-app.

```bash
npm run typecheck
npx expo export --platform android --platform ios
```

Before launch, test a Razorpay test-mode purchase on a phone, close and reopen checkout, verify webhook delivery and confirm the order appears as captured. Validate the pickup location and available couriers with a controlled COD order. Only assign a real AWB or request a pickup for a parcel you intend to ship. Check tracking on both screens. The included tests do not validate live credentials, a production MySQL migration, device-native payment processing or real courier operations.

## Provider references

- [Razorpay React Native integration](https://razorpay.com/docs/payments/payment-gateway/react-native-integration/standard/integration-steps-android/)
- [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)
- [Razorpay webhook verification](https://razorpay.com/docs/webhooks/validate-test/)
- [Shiprocket order lifecycle](https://apidocs.shiprocket.in/guides/order-lifecycle/)
- [Shiprocket webhooks](https://apidocs.shiprocket.in/guides/webhooks/)
- [Shiprocket tracking statuses](https://apidocs.shiprocket.in/guides/tracking-statuses/)
