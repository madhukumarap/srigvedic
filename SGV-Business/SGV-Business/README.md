# Sri G Vedic business dashboards

This source patch updates the Flutter provider app, React administration dashboard and the shared Sri G Vedic Node API. It targets the uploaded source after the SGV Role Management update. It leaves the Python Astrologer backend, customer app, payment signature checks, signing files and environment files alone. The existing Astrologer sign-in is available separately from the provider login.

## Install on Windows

Use a clean branch and keep your existing secrets and document key. Close the SGV development servers before changing files. Extract the ZIP once into the parent containing both repositories. The ZIP already contains a folder.

```powershell
Set-Location D:\astro
Expand-Archive -LiteralPath "$HOME\Downloads\SGV-Business.zip" -DestinationPath "D:\astro"
node .\SGV-Business\install.cjs
if ($LASTEXITCODE -ne 0) { throw "Resolve the preview conflicts first." }
node .\SGV-Business\install.cjs --apply
if ($LASTEXITCODE -ne 0) { throw "Installation failed." }
```

The installer checks each file against the baseline and tolerates Windows line endings. A full first install has 21 source changes. It skips already installed files, stops on unknown edits, and prints the backup path when it writes. If your checkout differs, merge only the named files from the payload into your current branch. Keep the backup outside source control.

### Check the SGV API

Use a separate test database before production. Run the check under the same account and environment as the API. This release uses the existing 41-model schema. It requires the previous partner, trash, enrolment, commerce and service-payment changes, including Payment.serviceRequestId. It adds no tables or columns.

```powershell
Set-Location D:\astro\SriGVedic\backend
npx prisma validate
npx prisma generate
node D:\astro\SGV-Business\check-db.cjs
if ($LASTEXITCODE -ne 0) { throw "Stop and check the existing schema or key." }
npm run dev
```

The check reads MySQL table names using the first returned column. It reports exact missing names and case mismatches, checks representative Prisma fields and checks that the existing 32-byte document key is readable. A successful check cannot prove that the key decrypts older documents. Test an existing authorised application from the dashboard. If the check fails, verify the selected database, schema version, application account and backups first. Avoid database reset, seed data, replacement keys and forced schema changes on the server.

### Build the admin and provider app

Use the project's existing dependencies, installed with its lockfile. For a local admin instance set the API base in the same PowerShell session that runs Vite. Replace the production URL below if your actual Nginx prefix differs.

```powershell
Set-Location D:\astro\SriGVedic\admin-dashboard
$env:VITE_API_URL = "http://127.0.0.1:4000/api/v1"
npm run dev
```

Use a test HTTPS endpoint for a physical phone and confirm that the selected API is running the updated code. This build uses the existing shared_preferences, http, image_picker and provider packages. The Flutter project must include its original pubspec, assets, Firebase configuration and signing setup.

```powershell
Set-Location D:\astro\AstroPandithAstrologer
flutter pub get
flutter analyze lib\screens\sgv_roles.dart lib\screens\sgv_work.dart lib\views\auth\login_screen.dart
flutter build apk --release --dart-define=SGV_API_URL=https://server.astropandith.com/srigvedicapi/api/v1
```

Install the release on an authorised USB test device with the matching signature.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices
& $adb -d install -r .\build\app\outputs\flutter-apk\app-release.apk
```

## Ubuntu deployment

Prefer your normal reviewed branch and release process. Alternatively place the extracted patch beside the SGV repository. The server option updates only the Node API and React admin. It does not install Flutter on Ubuntu. Keep a database backup and a secure copy of the existing document key. Store the previous admin build for rollback.

```bash
cd ~/srigvedic
node ~/SGV-Business/install.cjs --server-only
```

After reviewing the preview, use a shell that stops on the first failure. If you already applied and pulled the patch from Git, skip the installer step.

```bash
(
  set -e
  cd ~/srigvedic
  node ~/SGV-Business/install.cjs --server-only --apply
  cd backend
  npx prisma validate
  npx prisma generate
  node ~/SGV-Business/check-db.cjs
  cd ../admin-dashboard
  VITE_API_URL=https://server.astropandith.com/srigvedicapi/api/v1 npm run build
)
```

After all checks succeed, publish the generated dist directory using the existing admin hosting configuration. Coordinate the API, web and Flutter release. Older listing-submit clients receive an upgrade message to prevent older review actions bypassing the new business rules. The separate Astrologer service does not need a restart.

```bash
pm2 restart srigvedic-backend --update-env
curl --fail --show-error --retry 5 --retry-connrefused http://127.0.0.1:4000/api/v1/health
```

### Rollback

Run the backup installer from the same starting directory. Replace BACKUP_FOLDER with the actual printed path. Include --server-only for a server backup. Check that none of the updated files was edited again.

```powershell
Set-Location D:\astro
node .\BACKUP_FOLDER\install.cjs --restore
node .\BACKUP_FOLDER\install.cjs --restore --apply
```

Rebuild the corresponding clients and restart the SGV API. The backup restores source files only. The old app does not understand every new listing kind or state. If business data has already been entered, review it before reverting. Never overwrite later payments with an old database snapshot.

## Provider entry and role relationships

```mermaid
flowchart TD
 A[Provider OTP] --> B{Existing roles?}
 B -->|None| C[Choose role and submit documents]
 C --> D[Admin reviews role]
 D -->|Changes requested| C
 D -->|Approved| E[Role dashboard]
 B -->|Approved| F[Restore approved role]
 F --> E
 B -->|No approved role| G[Application status]
 G --> D
 E --> H[Profile]
 H -->|Switch approved role| E
 H -->|Request additional role| C
```

The app stores only the last role name per SGV account for dashboard selection. Every login checks grants on the server. A newly suspended role loses permission to fetch or change records. A pending role cannot open a workspace. New Temple Staff and property owner applications request supporting evidence. The office verifies the documents before approval.

| Role | Workflow | Limit |
| --- | --- | --- |
| Seller | Set shop profile, publish products, update stock and prices, accept, pack, ship, track and deliver | Only owned items are returned. A seller's items in one order share one parcel reference. |
| Teacher | Publish courses and batches, edit fees for future students, inspect enrolments, post notices and private classroom links | Additional approved teachers can assist with course content using their SGV user IDs. They cannot change team access, archive the owner's course or view the owner's finances. |
| Temple Staff | Create or update temples, set hours and sevas, authorise eligible priests, publish shared poojas, monitor bookings | Operates only on created or assigned temples. Staff must select an eligible Purohith for a temple ritual. |
| Purohith | Select an authorised temple, set ritual price, duration, slots and capacity, handle customer bookings and quote home requests | A Purohith alone cannot create a temple or assign temple access. Multiple temples can authorise the same priest. |
| Lodge or hotel owner | Create properties, add physical rooms by category, block nights, change nightly rates, manage readiness and stays | The existing SGV room model needs a nearby temple. A reservation covers one physical room. |
| Event organiser | Publish free or paid events, ticket types, capacity and deadline, link community or temple and track attendance | Paid participation depends on the existing verification flow. |
| Vastu consultant | Publish methods, fees and available slots. Accept, message, propose another time and complete requests | Alternative times are suggestions through messages. They do not automatically move the booking. |

For a temple-based pooja both staff and Purohith use the same public pooja, temple association, booking and priest schedule. For group poojas, matching bookings can share one published start time up to the specified capacity. Other overlapping rituals for the same Purohith are blocked.

## Administration

Sign in using an existing SUPER_ADMIN account to open the full business dashboard. Other admin accounts retain their existing restricted tools. In Providers & role approvals, review the identity image and masked or full banking details, validate supporting documents, select scopes if applicable and approve the role. Existing verified partners can also receive a direct assignment. No separate listing approval is needed.

The business pages provide creation, editing, hiding, archiving and restoration. A draft without a public record can be deleted. Archive preserves past transactions. The officer can manage teacher courses and batches under the latest requirements. The offerings table links to the roster, payment status and associated activity. The older records links retain access to earlier catalogues, unassigned requests and customer records.

Orders & shipping shows the overall order and seller-specific lines. Multi-seller fulfilment uses separate manual tracking references stored on each seller's items. The order advances to shipped or delivered only when all seller portions reach that state. Existing integrated single-shipment orders remain under the carrier integration. The patch does not buy multiple automatic Shiprocket labels.

Payments & settlements uses captured payments. Recording an external settlement stores a transfer reference against an eligible fulfilled item. It does not send money, verify a bank transfer, calculate commissions or change the buyer's payment state. The refund check compares a processed full refund with the payment provider. COD order value is separate from captured online receipts.

Reports use creation dates in IST. Each seller line is one transaction row. Course and attendance counts are enrolments, not unique people across courses. The overview uses stored captures and counts customer accounts, including account holders who also have provider roles. The admin snapshot loads all matching business data in one response and paginates in the browser. Test response sizes against your production volume.

## Integration and verification

No customer client was changed. Existing customer API paths remain. To use the extended services, customer clients must send eventId and optional ticket for event requests, serviceId and scheduledAt for Vastu, or courseId and batch for courses. A provider-only request without an offering ID is a custom request. Room availability returns stayTotal for date-specific pricing. Private classroom links, joining instructions and announcements appear on confirmed eligible service requests in the API. Rendering these extra fields in a customer app is outside this two-app change.

Automated checks used isolated MariaDB with the existing Prisma models, generated test accounts, synthetic KYC documents, a stub OTP and a simulated captured payment. All 103 HTTP checks passed. The admin compiled with TypeScript and Vite. Chromium opened all 14 business pages at 1440 and 390 pixels, including role review, listing forms, room editing, student and shipping dialogs. Dart analysis ran on the three changed files using a temporary Flutter 3.50.4 dependency setup because the uploaded source only contained lib. It returned four informational deprecations, no errors or warnings.

Before release, test the real Flutter build on a phone. Verify the live SMS route, property authorisation, two-role switching, order tracking and sandbox payment/refund behaviour. No live SMS, payment, payout, courier label, APK installation or production deployment was performed.
