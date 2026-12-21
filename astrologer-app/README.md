# Sri G Vedic Team – Astrologer App

Separate Expo React Native app for approved astrologers; connects to the updated Sri G Vedic Express/Prisma backend. The new backend routes and database models from the full requirements bundle are required.

## Start

1. Copy .env.example to .env and replace EXPO_PUBLIC_API_URL with the actual backend URL (ends in /api/v1).
2. Run npm install, npm run typecheck, npm start.
3. Use Expo Go with a compatible SDK, or npm run android for your native development build.

Default SDK is Expo 54 with React Native 0.81. To align with your existing customer mobile SDK, run `node bootstrap.cjs ../mobile-app/package.json --replace` before npm install. This reads dependency versions from your actual mobile project and preserves the old manifest. Use an HTTPS URL in production. Use a machine LAN IP on a real device during development, not localhost.

## Flow

- Verify phone through existing MSG91 OTP flow; complete account for new phone.
- Submit astrologer profile (name, specialty, languages, experience, bio and optional photo link).
- Super Admin/Content Admin approves profile in the dashboard.
- Refresh, toggle availability.
- View pending, confirmed and completed requests.
- Accept or decline; view question and voluntarily shared birth details.
- Send text replies after confirmation.
- Complete or cancel consultation.
- Material profile edits require approval again.

This app intentionally does not include mobile admin privileges, AI predictions, audio/video calling, push notifications, consultation payments or scheduled availability calendars; requirements for those were not specified. The new app has its own application identifier: com.srigvedic.astrologer.

Validation: strict TypeScript and Android Metro export passed. Native device installation, release signing and live backend credentials have not been tested.
