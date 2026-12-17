# Sri G Vedic — Admin dashboard (updated)

React + TypeScript + Vite frontend for your existing Express/Prisma backend. It is based on the uploaded `srcfrontend.zip`, the original backend upload/OTP update, and the schema fields you previously shared. It does not modify the backend or database.

## Run on Windows

```powershell
cd sri-g-vedic-dashboard
npm ci
Copy-Item .env.example .env
npm run dev
```

Open http://localhost:5173 and sign in with your existing administrator email/password. The app does not use or create a customer OTP for admin sign-in.

Set the correct API address:

```env
VITE_API_URL=http://localhost:4000/api/v1
VITE_ADMIN_UPDATE_METHOD=PATCH
VITE_ADMIN_ENABLE_DELETE=false
VITE_ADMIN_ENABLE_USER_EDIT=false
```

For a backend running on another reachable machine, replace localhost with that machine's IP/host. For HTTPS deployment use an HTTPS API origin or reverse proxy; browsers may block an HTTP API from an HTTPS frontend. The server must allow your dashboard origin in its CORS configuration. All VITE_ values are public client config. Never put a JWT signing secret, database password, SMS key or Razorpay private key here.

The complete archive includes a Vite entrypoint, dependency manifest and lockfile, all source, styles, icon, tests and config. You can use it as a new frontend folder. If you prefer to preserve your current project, back it up, replace src/ and index.html and copy public/icon.png. Ensure react, react-dom, lucide-react, Vite, the React Vite plugin and TypeScript are installed according to the package manifest. On an already working project you can simply keep your existing dependencies and install lucide-react if missing. Merge environment settings rather than deleting your own file.

Build for production:

```powershell
npm run build
npm run preview
```

Deploy `dist/` with your chosen web server. Use HTTPS for real admin sessions.

## Main problems fixed

| Original form/behavior | Updated behavior |
|---|---|
| All records used PUT for updates | PATCH by default (original /admin/:resource/:id backend); configurable PUT if the latest server explicitly uses it |
| Delete on every record | Hidden by default; original server has no DELETE route |
| Add/edit users, despite original admin user route being list-only | User details are read-only by default |
| Product sent a string `category` | Numeric optional `categoryId`; stock integer; active boolean |
| Pooja sent unsupported category | No category field; name, Kannada name, price, durationMinutes, imageUrl, active |
| Course sent name | title / titleKn, fee, duration, description |
| Event sent name/startDate/endDate and unrelated fields | title/titleKn, venue, startsAt/endsAt ISO dates, active |
| Status strings on product/content models | Correct boolean active (and published for Panchanga) |
| Publication data could omit title or use incorrect aliases | Required title, titleKn, author/category, optional price, fileUrl, coverImageUrl/imageUrl and active |
| Room templeId sent as text | Positive integer, with existing temple dropdown |
| Room and booking status values did not match enums | PENDING, CONFIRMED, CANCELLED, COMPLETED for bookings |
| Order fields paymentStatus/trackingNumber/adminNote were sent without known schema | Correct OrderStatus only; payment status is not manually faked |
| Panchanga date sent as raw string; notes guessed | ISO UTC day, known nullable fields, rahukala, language, details JSON, published boolean |
| Generic string/number conversion | Typed payload construction, required fields, integer/decimal/date/JSON validation, changed-only PATCH |
| Every saved token was trusted, even if no longer valid/admin | /auth/me validation, admin role checks and automatic 401 logout |
| Unclear loading/failure/stale states | Request timeout/abort, no silent list shape errors, loading/empty/error states and retry |

## Backend compatibility

The included backend baseline exposes:

- POST /api/v1/auth/admin-login -> {token,user} (email/password)
- GET /api/v1/auth/me -> {user}
- GET /api/v1/admin/overview -> users, products, orders, poojaBookings, roomBookings count values
- GET /api/v1/admin/:resource -> array (the frontend also understands common data/items/records wrappers)
- POST /api/v1/admin/:resource -> valid editable catalog
- PATCH /api/v1/admin/:resource/:id -> valid editable catalog or existing booking/order

The baseline supports reading 14 resources: users, products, temples, pandits, poojas, rooms, courses, publications, services, events, panchanga, orders, poojaBookings and roomBookings.

Creation is allowed by the supplied backend for SUPER_ADMIN, CONTENT_ADMIN, TEMPLE_ADMIN and STORE_ADMIN; FINANCE_ADMIN is not given create actions. The app displays each administrator's actual role from the backend, not a guessed role from the token. The original backend allows the five admin roles to edit its editable resources. Server-side authorization remains the true permission boundary. Some later versions of your server may authorize narrower actions; the UI displays a server 403 without signing you out.

### If your newer backend actually uses PUT

Inspect src/routes/index.js. If your route is `router.put("/admin/:resource/:id", ...)`, set:

```env
VITE_ADMIN_UPDATE_METHOD=PUT
```

Restart Vite after changing environment settings. No automatic repeated write is attempted across different HTTP methods.

The default does not send DELETE or edit user accounts because neither operation is supported by the supplied baseline. Enable flags only if your newer backend explicitly implements the respective endpoints and server-side authorization:

```env
VITE_ADMIN_ENABLE_DELETE=true
VITE_ADMIN_ENABLE_USER_EDIT=true
```

These opt-ins are restricted to SUPER_ADMIN in the UI. Hard delete is opt-in only for catalog resources; users, bookings and orders are never deleted here. Optional user editing does not expose role or phone changes. React permissions cannot substitute for the backend's actual checks.

### Forms and Prisma fields

Field definitions are centralized at `src/config/resources.ts`. The contract uses the previously shared Prisma model fields, including title on Course/Publication/CommunityEvent, categoryId on Product, name on Pooja, startsAt/endsAt on CommunityEvent, total on Order and published on PanchangaDaily. Unknown fields such as generic status, category on Pooja, startDate on events, notes on Panchanga and imageUrl on CommunityEvent are not sent.

The actual current Prisma schema and latest server are not available in this ZIP; compare any locally changed model before enabling a new field. If you use a changed schema with `startDate` rather than `startsAt`, for example, adjust that resource mapping. The admin route must accept the same names. No Prisma migration or database reset is required for this frontend.

Decimal values are finite numbers, IDs are integers, booleans are actual JSON booleans, event datetimes convert local time to ISO UTC, date-only values use UTC midnight, JSON fields are validated before submission. Optional empty strings are omitted on create and cleared with null on updates only for known nullable fields. Event end must be later than start. Category management has no baseline endpoint; enter an existing category ID or omit it. Room dropdowns get the actual temple list; if lookup fails, enter a valid temple ID manually.

Room/pooja booking dates and payment information are read-only; this avoids bypassing availability and payment validation through generic updates. The administrative booking status can be updated. Confirmation is not proof that an online payment succeeded. The UI does not manually set orders to PAID; the payment backend must determine that. Product ordering and Razorpay hardening are separate backend work.

## Dashboard usability

- Overview uses real API counts, never fabricated analytics.
- Responsive navigation, consistent maroon/cream and saffron design.
- Search and status filter over loaded rows, 10/25/50 row pagination.
- Actual server-supplied catalog image thumbnails with icon fallback.
- Record view, editable form dialog, show/hide password, refresh, role indicator, sign out.
- Uses sessionStorage for access token persistence within the tab; auto-migrates old sgv-token localStorage value once. This is not the same as an httpOnly cookie; server-side cookie/session architecture would be a separate security change.
- Frontend excludes known secret fields defensively from returned records; the backend itself must still sanitize responses before sending them.
- Original list endpoint returns at most 200 records. Pagination/filtering here is client-side over the fetched records; a server-side pagination/search contract is required to browse more than the backend limit. The UI indicates when 200 or more rows were loaded.

## Verification

Run:

```powershell
npm run typecheck
npm test
npm run build
```

The helper tests cover typed/changed-only payloads, known model fields, date validation, enum statuses, access flags and secret field filtering. The optional Playwright test uses synthetic API responses, not real customer data. To run it, first build and install Chromium or use an existing installation:

```powershell
# Windows with Microsoft Edge installed (adjust this path if needed):
$env:CHROMIUM_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
npm run test:e2e
```

Or run `npx playwright-core install chromium` and set CHROMIUM_PATH to an installed Chromium executable. On Linux the smoke script uses /usr/bin/chromium by default. Set SMOKE_SCREENSHOTS to a temporary folder if you wish to capture screenshots of the synthetic test data. The tests must not be run against live administrative data; the test intercepts all /api/v1 requests locally.

Manual integration checklist: start actual backend and dashboard; verify login and role; open overview; browse every module; create a product, pooja, publication and event with valid values; edit a catalog record; change visibility; check mobile app content; update a booking only through a permitted status; verify sign-out and expired JWT handling. Use a staging database and test records to avoid unintentional production changes.

Delivery verification: TypeScript and Vite production build passed, all 10 unit tests passed, and the browser smoke test passed for login, overview, product creation and editing, event fields, record details, search, status filters, permission-aware actions, responsive navigation, and expired sessions. Live backend/database integration was not performed.
