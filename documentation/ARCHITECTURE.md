# Architecture

Mobile (Expo React Native) and Admin (React/Vite) call the same versioned Express REST API over HTTPS. Express uses Prisma ORM with MySQL. JWT authenticates customers and staff; role checks protect admin endpoints. MSG91 is the OTP transport. Razorpay is used for payment order creation and server-side signature verification.

## Security boundaries
- Never ship MSG91 or Razorpay secret keys in mobile/admin bundles.
- Validate all request bodies and ownership on the server.
- Use HTTPS, production CORS allowlists, rate limiting, database backups and audit logging.
- Payment webhooks must be verified using the raw request body.
- Restrict admin resource permissions by role before production; the scaffold's generic admin route should be replaced by finer per-resource permissions.
