# Leafy

Leafy is a responsive multi-vendor plant marketplace and personal plant-care application. Customers shop approved nurseries, place cash-on-delivery orders or pay through PayFast's hosted card checkout, follow fulfilment, and optionally maintain a garden with their own reminders. Nursery owners manage listings, stock and their own order items. Administrators approve sellers, moderate the marketplace and review platform metrics.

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

## Commands

| Command                            | Purpose                                         |
| ---------------------------------- | ----------------------------------------------- |
| `npm.cmd run dev`                  | Start the local server with file watching       |
| `npm.cmd start`                    | Start the local server without watching         |
| `npm.cmd run env:generate-secrets` | Generate or rotate local application secrets    |
| `npm.cmd run db:migrate`           | Apply checksummed SQL migrations                |
| `npm.cmd run admin:provision`      | Create the initial non-public admin account     |
| `npm.cmd run db:seed`              | Seed repeatable demo data using local passwords |
| `npm.cmd test`                     | Run all tests                                   |
| `npm.cmd run test:coverage`        | Run tests with coverage                         |
| `npm.cmd run lint`                 | Run ESLint                                      |
| `npm.cmd run format:check`         | Verify formatting                               |
| `npm.cmd run check`                | Run lint, tests and formatting                  |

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

The Express application is exported from `src/index.js` for Vercel. The local-only listener lives in `src/server.js`, so importing the app in tests or a serverless runtime never opens a long-running port.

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

## PayFast card payments

Card details are entered only on PayFast's PCI-DSS hosted checkout. Leafy never requests or stores card numbers, expiry dates or CVVs. Visa and Mastercard are presented when PayFast enables those schemes for the merchant account. PayFast's public integration documentation uses a form POST redirect to Web Checkout rather than a documented hosted-fields JavaScript SDK, so Leafy displays a secure handoff preview and does not render local card inputs.

Start with a PayFast merchant sandbox account and obtain the values below from PayFast onboarding. Add them only to `.env` locally or to encrypted deployment environment variables; never commit them:

```dotenv
PAYFAST_MODE=sandbox
PAYFAST_MERCHANT_ID=
PAYFAST_MERCHANT_NAME=
PAYFAST_SECURED_KEY=
PAYFAST_RESPONSE_SECRET=
PAYFAST_STORE_ID=
```

`PAYFAST_RESPONSE_SECRET` is the merchant response key/secret used to verify PayFast's server callback according to the merchant integration guide. The four core values—merchant ID, merchant name, secured key and response secret—must all be present. If they are absent, the checkout clearly disables card payment instead of simulating a transaction. `PAYFAST_STORE_ID` is optional.

Keep `PAYFAST_MODE=sandbox` for integration testing. Change it to `live` only after PayFast supplies and activates valid production credentials. In either mode, `APP_ORIGIN` must be the public application origin; PayFast must be able to reach `POST /api/v1/payments/payfast/callback`. Production also requires HTTPS.

The application saves the order as pending, requests an access token from PayFast on the backend, and posts the customer to PayFast's hosted checkout. A browser return is never trusted as proof of payment. Only a callback with a valid response key and transaction reference can mark the order paid. Failed and cancelled payments can be retried from the order page, while pending card orders remain invisible to nursery fulfilment until verified.

PayFast references: [merchant onboarding](https://gopayfast.com/qa/get-started/), [hosted checkout documentation](https://gopayfast.com/wp-content/uploads/google-pay-developer-doc.pdf), and [supported checkout cards](https://gopayfast.com/qa/our-products-payfast/).

## Email and images

Password reset delivery is enabled only when all SMTP variables are configured. If SMTP is unavailable, Leafy returns a clear service-unavailable response and never exposes reset tokens in responses or logs.

The included demo images are optimized local WebP assets. Production uploads should use an S3-compatible object store configured through environment variables; Vercel's local function filesystem is not persistent.

## Testing

Unit tests cover money arithmetic, stock-related errors, order transitions, reminder recurrence, password rules, environment validation, PayFast initiation/callback verification and browser output encoding. Integration tests cover security headers, CSRF, authentication, role boundaries, seller approval, catalogue validation, checkout input, the external callback boundary, garden ownership and notifications.

For real-database verification, point `TEST_DATABASE_URL` at the isolated `leafy_test` database. Never run destructive test setup against a development or production database.

## Deploying to Vercel

1. Push the repository to a private Git host.
2. Import it into Vercel. Vercel detects the default Express export in `src/index.js`; no custom output directory is needed.
3. Provision hosted MySQL 8-compatible storage and external object storage in the same or a nearby region.
4. Configure `DATABASE_URL`, `SESSION_SECRET`, `COOKIE_SECRET`, `APP_ORIGIN`, `TRUST_PROXY=true`, PayFast credentials, SMTP values and storage values as Vercel environment variables.
5. Apply migrations through a controlled CI/administrative job, provision the first admin, deploy, and run role/checkout smoke tests against the hosted environment.

Do not deploy a local MySQL Workbench connection: Workbench is a GUI, not a hosted database.

## Product specification

See [PRD.md](./PRD.md) for the complete roles, requirements, acceptance criteria and roadmap.
