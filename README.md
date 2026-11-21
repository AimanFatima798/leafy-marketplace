# 🌿 Leafy

**Grow Green, Live Better.**

**Leafy** is a proposed **Plant Marketplace & Care Management System** for a 5th-semester Web Technologies project. It combines multi-nursery shopping with a simple personal plant garden and optional care reminders. The shopping experience is the primary focus; watering is only one feature.

> **Project status:** Planning / requirements stage. This repository documentation describes the product to be built; it is **not** a claim that the working application already exists.

## Overview

- **Customer:** Browse and search plants, manage wishlist/cart, place orders, track purchases, maintain _My Garden_ and reminders.
- **Nursery owner:** Register a nursery, get admin approval, list plants, manage stock and fulfil their order items.
- **Admin:** Approve nursery applications, manage categories/users, moderate listings and view marketplace reports.

## Technology Stack

| Layer               | Technology                                            |
| ------------------- | ----------------------------------------------------- |
| UI                  | HTML5, CSS3, Vanilla JavaScript, Bootstrap 5          |
| Backend             | Node.js + Express.js                                  |
| Database            | MySQL 8+ (managed locally using MySQL Workbench)      |
| SQL driver          | `mysql2` (parameterized queries)                      |
| Authentication      | Secure session cookies + password hashing             |
| Hosting             | Vercel (frontend and supported Express API functions) |
| Production database | Hosted MySQL-compatible provider                      |
| Images              | External object storage in production                 |

## Core Features

- Three secure, role-based dashboards.
- Nursery approval and individual seller inventory management.
- Plant catalogue with search, categories, filters, sorting and pagination.
- Plant detail pages with care information and nursery details.
- Wishlist, cart, checkout and order status tracking.
- **Cash on delivery / demo payment** for semester scope (no real payments).
- My Garden with care notes and editable in-app reminders.
- Admin reports and activity moderation.

See **[PRD.md](./PRD.md)** for full requirements, roles, screens, data model, API plan, security checklist and acceptance criteria.

## Brand & UI

Leafy uses a **minimal botanical green + cream design**, generous spacing and plant imagery.

| Purpose            | Colour    |
| ------------------ | --------- |
| Primary green      | `#5E8B6F` |
| Dark green         | `#3E5F4A` |
| Sage               | `#A3B18A` |
| Cream              | `#F6F3ED` |
| Beige              | `#EDE6DA` |
| Earth-brown accent | `#8D6E63` |
| Text               | `#2F3A33` |

Use colour combinations that meet accessible contrast requirements. All pages must be responsive and keyboard accessible.

## Planned Project Layout

```text
leafy/
├── public/
│   ├── css/
│   ├── js/
│   ├── images/
│   └── pages/
├── src/
│   ├── routes/
│   ├── controllers/
│   ├── services/
│   ├── repositories/
│   ├── middleware/
│   ├── config/
│   └── app.js
├── api/               # Vercel-supported Express entrypoint
├── database/
│   ├── migrations/
│   └── seeds/
├── tests/
├── .env.example
├── .gitignore
├── package.json
├── PRD.md
└── README.md
```

**Note:** Directories above are **planned**, not files provided in this documentation package.

## Local Development (once the application is implemented)

1. Install an LTS release of Node.js and MySQL 8+.
2. Clone/open your Leafy application repository.
3. Run `npm install` (after `package.json` and code are created).
4. Create your local database in MySQL and run the project's migrations/seeds.
5. Copy `.env.example` to `.env` and enter your local database credentials and session secrets.
6. Run the development script defined in `package.json` (for example `npm run dev`).
7. Open the local URL printed by the application and test each role.

**Example environment variable names** (the implementation must define and validate them):

```env
NODE_ENV=development
DATABASE_URL=mysql://user:password@localhost:3306/leafy
SESSION_SECRET=replace_with_a_long_random_secret
APP_ORIGIN=http://localhost:3000
```

Do not commit `.env`, real credentials or tokens. In production, use provider-issued database credentials and Vercel environment variables. Provision admin accounts through a protected seed/setup process; **never publish default admin passwords**.

## Deployment on Vercel (planned)

1. Push the code to a Git repository.
2. Create a Vercel project linked to the repository.
3. Configure Express with the currently supported Vercel entrypoint/runtime pattern.
4. Provision a hosted MySQL-compatible database accessible from Vercel.
5. Set `DATABASE_URL`, session secrets and permitted application origin as Vercel environment variables.
6. Run database migrations using an appropriate deployment step or controlled administrative task.
7. Configure an external image storage provider for user uploads.
8. Deploy, then test login, seller approvals, checkout, roles and dashboard data against the hosted database.

**Important:** MySQL Workbench is a database management interface, not an online database host. Vercel Functions are stateless: do not depend on permanent files inside the function filesystem or long-running background processes.

## Security & Quality Requirements

- Hash passwords with bcrypt or Argon2id.
- Enforce role permissions **and record ownership** on every protected API route.
- Use server-side validation and parameterized SQL queries.
- Use HTTPS, secure HttpOnly session cookies, CSRF protection for cookie-authenticated writes and rate limiting on authentication routes.
- Verify order totals and stock server-side; use transactions to prevent overselling.
- Limit upload file types/sizes; store uploads outside the serverless function filesystem.
- Store secrets in environment variables, not the public frontend.
- Use pagination, DB indexes, accessible UI, responsive layout and meaningful error handling.

## Project Milestones

- [ ] 1. Initialize app, pages, theme and database migrations.
- [ ] 2. Implement login, registration, roles and nursery approval.
- [ ] 3. Build catalogue and nursery plant/inventory CRUD.
- [ ] 4. Implement wishlist, cart, orders and transactional stock updates.
- [ ] 5. Add My Garden, reminders and order status history.
- [ ] 6. Add admin reports, testing, performance and security checks.
- [ ] 7. Deploy to Vercel with hosted MySQL and complete final demonstration.

Recommended workflow: **Build one module → test it → commit it to Git → continue.**

## Sample Demonstration Scenario

1. Admin approves a newly registered nursery.
2. Nursery adds a plant with price and stock.
3. Customer filters the shop, adds a plant to the cart and checks out.
4. Nursery confirms and marks its order item as delivered.
5. Customer adds that plant to My Garden and creates a reminder.
6. Admin views marketplace reports.

## License / Attribution

A license can be selected when the source-code repository is created. Use images, fonts and other assets only under appropriate permissions and give attribution where required.

---

**Leafy — Grow Green, Live Better.**
