# Deployment

## Backend
- Deploy Node.js 20/22 service and MySQL 8.
- Set all variables from `.env.example` in hosting secret manager.
- Run `npx prisma migrate deploy`, then seed a secure administrator.
- Put uploads behind authenticated upload endpoints/object storage; do not expose arbitrary filesystem paths.
- Configure Razorpay webhook to `/api/v1/payments/webhook`.

## Mobile Android
- Set `EXPO_PUBLIC_API_URL` to the HTTPS API base.
- `npx expo prebuild --platform android`
- `npx expo run:android` for local testing.
- For release: configure Android signing credentials and build an AAB with EAS or Gradle.

## Admin
- Set `VITE_API_URL` to the HTTPS API base.
- `npm run build`, deploy `dist/` to static hosting.
