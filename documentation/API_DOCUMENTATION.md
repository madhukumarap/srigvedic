# API reference

Base URL: `/api/v1`

## Auth
- `POST /auth/register` — `{name, place?, age?, phone, email?}`; creates profile and sends OTP.
- `POST /auth/send-otp` — `{phone}`.
- `POST /auth/verify-otp` — `{phone, otp}`; returns `{token,user}`.
- `POST /auth/admin-login` — `{email,password}`.
- `GET /auth/me` — bearer token.

## Customer
- `GET /home`
- `GET /products`, `/courses`, `/publications`, `/services`, `/temples`, `/poojas`, `/community/events`
- `GET /panchanga/today`
- `GET /temples/:id/pandits`
- `GET /temple-rooms/availability?templeId=&checkIn=&checkOut=`
- `POST /pooja-bookings` bearer: `{templeId,panditId?,poojaId,scheduledAt,devoteeDetails}`
- `POST /room-bookings` bearer: `{roomId,checkIn,checkOut,guests}`
- `GET /bookings/my` bearer
- `GET/PATCH /users/profile` bearer

## Payments
- `POST /payments/create-order` bearer: `{amount,orderId?,poojaBookingId?,roomBookingId?}`
- `POST /payments/verify` bearer: Razorpay checkout response fields.
- `POST /payments/webhook` — Razorpay webhook endpoint.

## Admin
- `GET /admin/overview`
- `GET /admin/:resource`
- `POST /admin/:resource`
- `PATCH /admin/:resource/:id`

Resources: users, products, temples, pandits, poojas, rooms, courses, publications, services, events, panchanga, orders, poojaBookings, roomBookings.

Admin APIs require a staff JWT. Production deployment should enforce per-role, per-resource access.
