# Database

Prisma schema is in `backend/prisma/schema.prisma`. It includes users/OTP, role enum, content and Panchanga, product catalogue/cart/order, temples/Pandits/poojas, room reservations, Gurukula courses/enrolments, publications, services, community events, payments, notifications, device tokens and audit logs.

Apply changes with `npx prisma migrate dev --name descriptive_name`. Production: `npx prisma migrate deploy`.
