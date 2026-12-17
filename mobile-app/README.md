# Sri G Vedic Mobile

React Native + Expo TypeScript starter application with a complete navigable mobile source structure.

## Setup
1. Extract this project.
2. Install Node.js 22.13+.
3. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL`.
4. Run `npm install`.
5. Run `npx expo install --fix` and `npx expo-doctor` to align packages with the installed Expo SDK.
6. Run `npx expo start --clear`.

For Android emulator, `http://10.0.2.2:4000/api/v1` reaches the host computer's localhost. For a physical phone, use your PC's LAN IP, e.g. `http://192.168.x.x:4000/api/v1`.

## Included screens/modules
Splash, phone registration, OTP verification, home, Panchanga, products, product details, cart, orders, temples, pandits, poojas, rooms, courses, publications, services, events, astrology, bookings and profile. English/Kannada language switch is included.

## API contract
The app calls the routes listed in `src/api/endpoints.ts`. Your server must expose those routes. Response list parsing accepts either an array or `{data: []}`, `{items: []}`, or `{records: []}`. Adjust the endpoint map to match your backend.

Authentication routes assumed:
- `POST /auth/register`
- `POST /auth/send-otp`
- `POST /auth/verify-otp` -> `{ token, user }`

Catalog routes assumed:
- `GET /home`
- `GET /panchanga/today`
- `GET /products`, `/temples`, `/pandits`, `/poojas`, `/rooms`, `/courses`, `/publications`, `/services`, `/events`, `/astrology`
- `GET /bookings/my`, `GET /orders/my`
- `POST /pooja-bookings`, `POST /room-bookings`, `POST /orders`

These route names are integration assumptions, not verified endpoints from the uploaded backend. Update `src/api/endpoints.ts` and API methods to match the actual server.

## Important
- No image file is imported by this project. The old `assets/logo.png` import that Metro interpreted as JavaScript has been removed; splash uses a text Om mark until you add a verified PNG/JPG asset.
- Razorpay checkout and MSG91 OTP delivery need server-side integration and credentials. The app includes the booking/order flow screens and API integration points, but does not fake a payment success. Add your Razorpay native SDK/payment backend after confirming the exact backend payment API.
- The package versions are proposed for Expo SDK 58. Run `npx expo install --fix` after installation to let Expo resolve the exact compatible versions for your local SDK release.
