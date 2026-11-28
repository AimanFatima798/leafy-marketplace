# Leafy

Leafy is a responsive multi-vendor plant marketplace and personal plant-care application. Customers shop approved nurseries, place cash-on-delivery orders, follow fulfilment, and optionally maintain a garden with their own reminders. Nursery owners manage listings, stock and their own order items. Administrators approve sellers, moderate the marketplace and review platform metrics.

## Technology

- HTML5, CSS, vanilla JavaScript and Bootstrap 5
- Node.js and Express 5
- MySQL 8 with `mysql2` parameterized queries
- DB-backed opaque sessions, signed HttpOnly cookies, CSRF protection and bcrypt password hashing
- Vitest and Supertest
- Vercel's zero-configuration Express deployment pattern

## Prerequisites

- Node.js 22 or newer
- MySQL Server 8 or newer (MySQL Workbench is useful for administration, but the MySQL Server service must also be running)
- npm
- A public Vercel Blob store for nursery plant-image uploads

## Local setup

1. In MySQL Workbench, create development and test databases and least-privilege users. Replace the example passwords before running these statements:

   ```sql
   CREATE DATABASE leafy CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
   CREATE DATABASE leafy_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

   CREATE USER 'leafy_app'@'localhost' IDENTIFIED BY 'choose-a-strong-local-password';
   CREATE USER 'leafy_test'@'localhost' IDENTIFIED BY 'choose-a-different-test-password';
   GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
     ON leafy.* TO 'leafy_app'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, DROP
     ON leafy_test.* TO 'leafy_test'@'localhost';
   FLUSH PRIVILEGES;
   ```

2. Install dependencies:

   ```powershell
   npm.cmd install
   ```

3. Copy `.env.example` to `.env`, set the database URLs, then securely generate two different application secrets. `.env` is ignored by Git. Running the generator again rotates the secrets and signs out existing sessions.

   ```powershell
   Copy-Item .env.example .env
   npm.cmd run env:generate-secrets
   ```

4. Apply the schema:

   ```powershell
   npm.cmd run db:migrate
   ```

5. Provision an administrator. Set `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` only in your local `.env`, then run:

   ```powershell
   npm.cmd run admin:provision
   ```

6. Optionally set the two `SEED_*_PASSWORD` values in `.env` and add repeatable demonstration data:

   ```powershell
   npm.cmd run db:seed
   ```

   The seed creates `customer@example.com` and `nursery@example.com`; their passwords are the local values you supplied. It never contains or prints a default password.

7. Start the application and open `http://localhost:3000`:

   ```powershell
   npm.cmd run dev
   ```

PowerShell on some Windows systems blocks `npm.ps1`; `npm.cmd` runs the same npm CLI without changing the machine's execution policy.

### Plant image uploads

Create a public Blob store in the Vercel project and set `BLOB_READ_WRITE_TOKEN` in the server environment. For local testing, copy the same token into the ignored `.env` file. If the token is absent, listing fields and existing images remain editable, but the form clearly disables new uploads instead of writing files locally or pretending an upload succeeded.

Nursery images upload directly from the browser to Vercel Blob with a short-lived, server-issued token. The server limits the token to the authenticated nursery's path, JPG/PNG/WebP, 5 MB per file and five images per listing. It then verifies Blob metadata and file signatures before storing only the URL, storage key, content type, original filename and size in MySQL. Temporary uploads expire after one day unless a listing is saved successfully. Raw image binaries and storage credentials never enter MySQL or frontend code.

## Commands

| Command                             | Purpose                                         |
| ----------------------------------- | ----------------------------------------------- |
| `npm.cmd run dev`                   | Start the local server with file watching       |
| `npm.cmd start`                     | Start the local server without watching         |
| `npm.cmd run env:generate-secrets`  | Generate or rotate local application secrets    |
| `npm.cmd run db:migrate`            | Apply checksummed SQL migrations                |
| `npm.cmd run admin:provision`       | Create the initial non-public admin account     |
| `npm.cmd run db:seed`               | Seed repeatable demo data using local passwords |
| `npm.cmd run db:seed-sample-plants` | Add the idempotent 12-plant demo catalogue      |
| `npm.cmd run db:verify-images`      | Verify image persistence in the test database   |
| `npm.cmd run push:generate-keys`    | Generate VAPID and subscription-encryption keys |
| `npm.cmd run reminders:dispatch`    | Dispatch one batch of due Web Push reminders    |
| `npm.cmd run reminders:worker`      | Run the persistent reminder delivery worker     |
| `npm.cmd run audit:responsive`      | Run the real-browser responsive layout audit    |
| `npm.cmd test`                      | Run all tests                                   |
| `npm.cmd run test:coverage`         | Run tests with coverage                         |
| `npm.cmd run lint`                  | Run ESLint                                      |
| `npm.cmd run format:check`          | Verify formatting                               |
| `npm.cmd run check`                 | Run lint, tests and formatting                  |

The responsive audit requires a Chromium-based browser. Set `BROWSER_PATH` if it is not installed
in a standard Windows, macOS or Linux location. Public pages are always checked; dashboard pages
use the local seed/admin environment variables when available. The ignored
`test-results/responsive` report never includes credentials.

## Organization

```text
public/                   Browser application, styles and optimized imagery
src/config/               Validated environment and MySQL pool
src/routes/               HTTP routing and request validation
src/services/             Business rules and response shaping
src/repositories/         Parameterized SQL and transaction boundaries
src/middleware/           Authentication, authorization, CSRF, limits and errors
src/lib/                  Reusable money, status, pagination and security helpers
database/migrations/      Ordered checksummed MySQL schema migrations
scripts/                  Migration, seed and secure admin commands
tests/unit/               Pure business/security tests
tests/integration/        Express API and middleware boundary tests
```

`src/index.js` assembles the Express application. `src/app.js` exports both the testable application factory and a lazy Vercel request handler, while the local-only listener lives in `src/server.js`. Importing the app in tests or a serverless runtime never opens a long-running port.

## Security model

- Passwords use bcrypt with a work factor of 12.
- Session cookies are signed, HttpOnly, SameSite and Secure in production. Only SHA-256 hashes of opaque session tokens are stored in MySQL.
- State-changing requests require a short-lived CSRF token and the configured application origin.
- Protected routes enforce both role and resource ownership. Sellers query only their nursery ID; customers query only their user ID.
- All SQL values use prepared parameters. Dynamic sorting and column names come only from server-owned allowlists.
- Checkout locks cart/product rows, rechecks stock and price, uses conditional stock updates and commits order snapshots atomically.
- Login, password reset and contact routes are rate-limited. Logs redact credentials, cookies and authorization data.
- Admin provisioning is CLI-only. Sensitive admin actions create audit records.
- Public UI values are encoded before HTML insertion and image URLs are protocol-restricted.

## Public shopping and checkout

Home, Shop, plant details, Wishlist, Cart, Checkout, order confirmation and guest tracking are public. Guest carts and wishlists persist in `localStorage` with plant IDs and quantities only; prices, availability and totals always come from the server. A signed-in customer's guest selections are merged into their database-backed cart and wishlist using server-side stock and ownership checks.

Guest checkout stores contact details separately from account records, creates inventory and order records in one transaction, and adds PKR 250 delivery once per order. The browser generates an idempotency key and a private tracking token; MySQL stores only the token's SHA-256 hash. Guests need both the order number and token to track or claim an order, so email matching alone cannot expose or attach an order.

Cash on Delivery is the only payment method for new orders and always starts with a `pending` payment status. The server assigns `payment_method = 'cod'`; clients cannot select or override it. Historical gateway and simulated-payment records remain untouched for audit and order-history purposes, but no card flow is exposed or processed for new checkout.

## Watering reminders and Web Push

Care reminders use a start date, Pakistan-time delivery time and duration. A six-day reminder schedules one occurrence per day for six days, advances across month/year boundaries and completes automatically after its final occurrence. Pausing preserves the remaining count; resuming schedules the next future occurrence at the selected Pakistan time. Cancelling is a soft state change so reminder history is retained.

Web Push subscriptions are created only after the customer clicks **Enable notifications**. MySQL stores the push endpoint and keys as AES-256-GCM ciphertext plus a one-way endpoint hash; raw subscriptions are never returned to another user or written to logs. A unique `(reminder, subscription, scheduled time)` database key prevents the same occurrence from being queued twice. Expired HTTP 404/410 subscriptions are deactivated automatically, while temporary failures use bounded retries. The service worker displays the plant, reminder, day number and a link back to My Garden. The test button targets only the current device's registered endpoint.

Generate credentials once per environment and copy the output into secret environment-variable stores, never source control:

```powershell
npm.cmd run push:generate-keys
```

Set all four variables together on Vercel and on the Railway reminder worker:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (for example `mailto:admin@example.com`)
- `PUSH_SUBSCRIPTION_ENCRYPTION_KEY` (32 random bytes, base64 encoded)

The same VAPID and encryption values must be used by both services. Railway also needs the restricted `DATABASE_URL`, verified TLS settings, and `REMINDER_WORKER_INTERVAL_SECONDS` (default 30). Create a separate Railway service from this repository with start command `npm run reminders:worker`, no public domain, and an always-restart policy. This persistent worker is used because Vercel functions cannot remain alive between requests, and daily cron timing is not precise enough for user-selected reminder times.

Apply migration `007_push_care_reminders.sql` with an administrative database credential before deploying the new application code. `npm run db:migrate` uses `DATABASE_ADMIN_URL` when supplied, while the running app and worker continue using the least-privilege `DATABASE_URL`.

Leafy includes a web app manifest and service worker, so supported browsers can install it. On iPhone/iPad, Web Push requires iOS/iPadOS 16.4 or newer and the site must be added to the Home Screen before notification permission is requested. Browsers and operating systems may suppress notifications through Focus, battery-saving or notification settings. Web Push can request vibration and normal notification behavior, but a website cannot force audible sound or bypass device settings. Delivery must therefore be confirmed with **Send test notification** on each real target device; automated tests cannot prove carrier/device delivery.

Nursery owners configure a minimum and maximum working-day delivery duration per plant; existing and new listings default to 3–5 days. Product Details and Checkout receive date-only estimates calculated on the server using the Pakistan calendar date. Sundays and active public holidays are skipped, and mixed carts use the slowest selected product window. Checkout snapshots both the configured duration and confirmed date range onto the order, so later listing or calendar changes cannot rewrite a customer's promised estimate.

The database seeds Pakistan's fixed annual national holidays, including Pakistan Day on 23 March. Admins manage the calendar under **Admin → Delivery Holidays** and add confirmed year-specific dates for Eid, Ashura, and other lunar holidays. Existing order estimates are preserved and are not recalculated retroactively.

## Order lifecycle

Order fulfilment is stored at item level so a multi-nursery order can progress independently without duplicating order data. Overall order status is derived from those item rows:

- Active orders contain at least one `pending`, `confirmed`, `packed` (shown as Processing), or `shipped` item.
- Delivered orders contain only delivered or cancelled items and at least one delivered item.
- Cancelled orders contain only cancelled items.

Customer cancellation locks the order and all items in one MySQL transaction, allows cancellation only while every item is pending, restores inventory once, records status history, and retains the order permanently. Nursery transitions use the same locked item rows and cannot move a cancelled or delivered item again. Admin order views query these real records as All, Active, Delivered, and Cancelled groups; successful-sales totals include delivered items only.

## Email and images

Password reset delivery is enabled only when all SMTP variables are configured. If SMTP is unavailable, Leafy returns a clear service-unavailable response and never exposes reset tokens in responses or logs.

The included seed images remain optimized local WebP assets. Nursery uploads use Vercel Blob because Vercel Functions do not provide persistent local file storage. The first ordered `plant_images` record is used as the Shop and Inventory thumbnail; all records are shown on Plant Details and in Edit Plant.

## Testing

Unit tests cover money arithmetic, stock-related errors, order transitions, reminder recurrence, password rules, environment validation, guest checkout security and browser output encoding. Integration tests cover security headers, CSRF, authentication, role boundaries, seller approval, catalogue validation, authenticated and guest checkout input, garden ownership and notifications.

For real-database verification, point `TEST_DATABASE_URL` at the isolated `leafy_test` database. Never run destructive test setup against a development or production database.

## Deploying to Vercel

1. Push the repository to a private Git host.
2. Import it into Vercel. Vercel detects the default request handler in `src/app.js`; no custom output directory is needed.
3. Provision hosted MySQL 8-compatible storage and external object storage in the same or a nearby region.
4. Connect a public Vercel Blob store, then configure `DATABASE_URL`, `DATABASE_TLS=true`, `DATABASE_SSL_CA_BASE64`, `DATABASE_DIAGNOSTIC_TOKEN`, `SESSION_SECRET`, `COOKIE_SECRET`, `BLOB_READ_WRITE_TOKEN`, `APP_ORIGIN`, `TRUST_PROXY=true`, all Web Push values listed above, and any SMTP values as Vercel environment variables. Use a restricted application database user and base64-encode the provider's trusted CA PEM; production startup fails closed when verified database TLS is missing. Generate the diagnostic token with at least 32 cryptographically random bytes and keep it server-side; it authorizes only sanitized error codes, never raw errors or credentials.
5. Apply migrations through a controlled CI/administrative job, provision the first admin, deploy, and run role/checkout smoke tests against the hosted environment.

For production provisioning, run migrations with the administrative connection and then run `npm run db:provision-user` with `DATABASE_ADMIN_URL`, a generated `DATABASE_APP_PASSWORD`, and `DATABASE_SSL_CA_BASE64`. Only the resulting restricted `leafy_app` URL belongs in the Vercel `DATABASE_URL`; never store the administrative URL in Vercel.

Vercel installs build tooling, runs `npm run build`, and traces only the runtime packages into the deployed function. Browser assets are versioned under `public/` and must be rebuilt and committed with `npm run build` whenever their source changes.

## Database backups

Enable a recurring Railway volume backup as soon as the workspace is on a plan that supports scheduled backups, then test restoration into an isolated database. Railway Trial workspaces do not expose manual or scheduled volume backups. Until an upgrade, create encrypted off-platform dumps with `mysqldump --single-transaction --no-tablespaces` over verified TLS and retain multiple dated copies. Never treat an untested dump as a completed backup.

Do not deploy a local MySQL Workbench connection: Workbench is a GUI, not a hosted database.

## Product specification

See [PRD.md](./PRD.md) for the complete roles, requirements, acceptance criteria and roadmap.
