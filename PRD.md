# Leafy — Product Requirements Document (PRD)

> **Product:** Leafy — Plant Marketplace & Care Management System  
> **Tagline:** *Grow Green, Live Better.*  
> **Version:** 1.0 | **Status:** Semester-project specification  
> **Target:** 5th-semester Web Technologies project | **Difficulty:** Easy–Medium  
> **Platform:** Responsive web application (desktop, tablet and mobile)

## 1. Product Summary

**Leafy** is a multi-vendor plant-shopping and personal plant-care platform. Customers discover and buy plants from approved nurseries and keep an optional **My Garden** collection with simple care reminders. Nursery owners list plants, maintain stock and fulfil orders. An administrator approves sellers, moderates content and oversees marketplace activity.

**Product positioning:** Plant shopping is the primary experience; watering reminders are **one small feature**, not the focus of the site.

### Goals

1. Make it easy to discover plants suitable for indoor and outdoor spaces.
2. Give small nurseries a simple online selling dashboard.
3. Offer customers useful plant guidance, wishlists and an optional personal garden.
4. Build an accessible, secure, database-backed system that can be deployed to Vercel and expanded later.

### Primary users

- **Customer:** browses, buys and cares for plants.
- **Nursery owner:** manages a nursery, listings, inventory and fulfilment.
- **Admin:** approves nurseries and moderates the platform.

## 2. Scope

### In scope — MVP

- Public landing page, shop, plant details, about/contact and help pages.
- Authentication, password reset, profiles and role-based access.
- Nursery registration and admin approval before publishing listings.
- Plant categories and CRUD operations for nurseries.
- Search, sorting, filters, product pagination and stock visibility.
- Wishlist, cart and checkout using **cash on delivery (COD)** or **credit/debit card** through PayFast's secure hosted checkout.
- My orders, status history and nursery fulfilment views.
- My Garden with owned-plant entries, notes and user-managed reminder schedules.
- Admin management of users, nurseries, categories and listings.
- Basic sales/marketplace reporting and in-app notifications.

### Should have (after MVP)

- Verified-purchase ratings and reviews.
- Nursery low-stock notifications and exportable reports.
- Product images hosted in object storage.
- Clear policy pages (privacy, returns, delivery expectations).

### Out of scope — semester version

- Real payment processing, refunds through payment gateways or live bank integration.
- Real-time shipping/GPS and courier APIs.
- AI disease recognition, AI plant identification and real-time AI recommendations.
- Live chat, native Android/iOS apps and complex subscription services.
- Automated care guarantees or horticultural diagnosis.

## 3. User Roles & Permissions

| Feature | Customer | Nursery Owner | Admin |
|---|:---:|:---:|:---:|
| View public plant listings | ✓ | ✓ | ✓ |
| Manage personal account | ✓ | ✓ | ✓ |
| Cart, checkout, wishlist | ✓ | — | — |
| My Garden and reminders | ✓ | — | — |
| Create nursery profile | — | ✓ | — |
| Add/update own listings | — | ✓ (approved only) | Moderate |
| View/update own nursery's order items | — | ✓ | Audit / resolve |
| Approve or reject nursery applications | — | — | ✓ |
| Manage categories and user status | — | — | ✓ |
| View platform-wide reports | — | — | ✓ |

**Enforcement:** The server checks authentication, role, ownership and account approval on **every protected request**. Hiding buttons in the UI is not authorization.

## 4. User Journeys

### 4.1 Customer purchase journey

1. Visit homepage and browse featured plants.
2. Search or filter by plant type, indoor/outdoor, lighting, price and availability.
3. Open plant detail page; review images, price, stock, nursery and care guidance.
4. Add item to wishlist or cart; update quantity.
5. Sign in (if needed), enter delivery/contact details and confirm COD/demo checkout.
6. Receive an order number and view order status/history.
7. After the item is delivered, optionally add it to **My Garden**.
8. Create personal reminders or notes (no automated claim that schedule is universally correct).
9. After delivery, submit an eligible purchase review (post-MVP).

### 4.2 Nursery owner journey

1. Register an account and submit nursery details.
2. Wait for admin approval; until approved, publishing products is blocked.
3. Add plant listings with category, price, stock, photos and care information.
4. View incoming order items for this nursery only.
5. Confirm and process items; update permitted fulfilment states.
6. Review sales and low-stock indicators; edit listings and replenish inventory.

### 4.3 Admin journey

1. Sign in to protected admin dashboard.
2. Review and approve/reject pending nursery applications.
3. Manage categories and moderate plant listings or user accounts.
4. Monitor orders, resolve reports and view overall statistics.
5. Inspect audit records for sensitive administrative actions.

## 5. Pages & Navigation

### Public

- `/` — Home (hero, search, featured categories, featured plants, nursery highlights)
- `/shop` — Plant catalogue with filters, sorting and pagination
- `/plants/:slug` — Plant details, images, care information and seller profile
- `/about` — About Leafy
- `/contact` — Contact/help form
- `/login`, `/register`, `/forgot-password`, `/reset-password` — Auth flows

### Customer dashboard

- `/customer` — Overview: recent orders, favourite plants, garden snapshots
- `/customer/wishlist` — Saved products
- `/customer/cart` — Shopping cart
- `/customer/checkout` — Delivery/contact + checkout
- `/customer/orders` and `/customer/orders/:id` — Order history and details
- `/customer/garden` — My Garden; plant entries and care notes
- `/customer/reminders` — Reminder list and completion controls
- `/customer/profile` — Personal information, address and security

### Nursery owner dashboard

- `/nursery` — Performance overview and alerts
- `/nursery/profile` — Nursery business profile and approval status
- `/nursery/plants` — Listings and stock
- `/nursery/plants/new` — Add product
- `/nursery/orders` — This nursery's order items and fulfilment
- `/nursery/reports` — Sales and inventory summaries

### Admin dashboard

- `/admin` — Platform overview
- `/admin/users` — Manage user statuses
- `/admin/nurseries` — Pending applications/approvals
- `/admin/categories` — Category management
- `/admin/plants` — Listings moderation
- `/admin/orders` — Order monitoring
- `/admin/reports` — Summary metrics

**Navigation principle:** Shop-first browsing, consistent top navigation for public/customer views and clear left sidebar for nursery/admin views. Watering reminders should not dominate the landing page or global navigation.

## 6. Functional Requirements

### FR-01 Authentication and profiles

- Email/password signup and login for customers and nursery owners.
- Store password hashes using **bcrypt** or **Argon2id**, never plaintext.
- Email uniqueness; verify email before privileged functions when email delivery is configured.
- Use short-lived, signed, **HttpOnly + Secure + SameSite** session cookies (or a carefully implemented equivalent); support logout, session expiry and forgot-password token flow.
- Do not expose admin signup publicly; initial admin account must be provisioned securely.
- Validate inputs on client and server; show clear error messages.

### FR-02 Nursery onboarding

- Owners submit nursery name, description, contact info, service area and basic profile.
- Status: `pending`, `approved`, `rejected`, `suspended`.
- Only approved owners may publish listings or fulfil new orders.
- Admin approvals and rejections require a recorded timestamp and reviewer.

### FR-03 Plant catalogue

- Plant attributes: name, slug, nursery, category, price, currency, stock, description, images, indoor/outdoor, light level, soil guidance, care guidance, listing status.
- Search by name; filter by category, price, location/service area, plant type, light and stock.
- Server-side pagination and validated sort options; show empty states and out-of-stock labels.
- Nursery can edit/archive **only its own** products; admins can moderate listings.

### FR-04 Wishlist and cart

- Authenticated customers can save/remove wishlist items.
- Cart items reference products and quantity; enforce quantity > 0 and available stock.
- Recalculate prices and stock on the **server** at checkout; never trust client totals.
- Support adding/removing items and updating quantities.

### FR-05 Checkout and orders

- Collect delivery name, phone and address; show itemized totals and payment method.
- Support COD and PayFast hosted card payment without collecting or storing raw card details.
- Create order and order_items in a **database transaction** and prevent overselling by locking/conditional stock updates.
- Store **price snapshot** and **nursery_id snapshot** on each order item.
- One order may contain items from multiple nurseries; each nursery sees and changes **only its own items**. Overall order status is derived from item-level fulfilment states.
- Item states: `pending`, `confirmed`, `packed`, `shipped`, `delivered`, `cancelled`. Enforce allowed transitions.
- Cancellation/restocking must be transactional; prevent duplicate completion or refund actions.
- Customer can view own orders; an owner cannot view another owner's order items or private customer details unrelated to its items.

### FR-06 My Garden & reminders

- Customers can add a plant after a delivered purchase; optionally allow manually added plants with a custom name.
- Save nickname, acquired date, care notes and optional image.
- Create/edit/pause/delete **simple** reminders (watering, fertilizing, inspection).
- View upcoming and completed reminders; mark done to compute a next due date based on the saved recurrence interval.
- Display reminders in-app when a customer visits. **Email/push scheduling is not required in MVP.**
- Use gentle guidance: plant care varies with species, climate, seasons and conditions.

### FR-07 Admin & reporting

- Admin filters users/nurseries, approves applications and manages categories.
- Basic cards: total customers, approved nurseries, active products, orders and completed-order sales.
- Nursery reports: active listings, low stock, order count, confirmed revenue by period.
- Protect exports and administrative actions; track sensitive changes in `audit_logs`.

### FR-08 Notifications and reviews

- In-app notifications for nursery approval, order placement and order updates.
- Store read/unread state; customers only view their own notifications.
- Post-MVP reviews require a delivered purchase; at most one review per customer per purchased order item (or other documented rule).

## 7. Data Model (MySQL 8+)

All primary keys use `BIGINT UNSIGNED` or UUID consistently; foreign keys and timestamps are required. Exact SQL definitions will be written during implementation.

| Table | Key fields and purpose |
|---|---|
| `users` | `id`, `name`, `email` UNIQUE, `password_hash`, `role`, `status`, `created_at` |
| `sessions` | `id`, `user_id`, `token_hash`, `expires_at`, `revoked_at` (if DB-backed sessions) |
| `password_reset_tokens` | `id`, `user_id`, `token_hash`, `expires_at`, `used_at` |
| `nurseries` | `id`, `owner_user_id` FK, `name`, `description`, `service_area`, `approval_status`, `reviewed_by`, `reviewed_at` |
| `categories` | `id`, `name`, `slug` UNIQUE, `description`, `is_active` |
| `plants` | `id`, `nursery_id`, `category_id`, `slug`, `name`, `price`, `stock_quantity`, `description`, `plant_type`, `light_level`, `soil_info`, `care_info`, `status` |
| `plant_images` | `id`, `plant_id`, `image_url`, `alt_text`, `sort_order` |
| `wishlists` | `id`, `user_id`, `plant_id`, `created_at` (UNIQUE user + plant) |
| `carts` | `id`, `user_id` UNIQUE |
| `cart_items` | `id`, `cart_id`, `plant_id`, `quantity` (UNIQUE cart + plant) |
| `orders` | `id`, `user_id`, `order_number` UNIQUE, `delivery_name`, `phone`, `address_snapshot`, `total_amount`, `payment_method`, `payment_status`, `created_at` |
| `order_items` | `id`, `order_id`, `plant_id`, `nursery_id`, `unit_price_snapshot`, `quantity`, `status` |
| `order_item_status_history` | `id`, `order_item_id`, `old_status`, `new_status`, `changed_by`, `changed_at` |
| `garden_plants` | `id`, `user_id`, `plant_id` nullable, `source_order_item_id` nullable, `nickname`, `acquired_at`, `notes` |
| `care_reminders` | `id`, `garden_plant_id`, `type`, `interval_days`, `next_due_at`, `is_active`, `last_completed_at` |
| `notifications` | `id`, `user_id`, `type`, `title`, `body`, `is_read`, `created_at` |
| `reviews` | `id`, `user_id`, `order_item_id` UNIQUE, `rating`, `comment`, `created_at` (post-MVP) |
| `audit_logs` | `id`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `created_at` |

**Relationships:** Users → orders → order_items; nurseries → plants → plant_images; users ↔ plants via wishlists; users → garden_plants → care_reminders; order_items → order_item_status_history. Use foreign keys, indexes on filtering/join columns, unique constraints, decimal monetary values and transaction boundaries.

### Database rules

- `price` and monetary snapshots use `DECIMAL(10,2)` or larger, **not FLOAT**.
- Index `plants(category_id, status)`, `plants(nursery_id)`, `orders(user_id, created_at)`, `order_items(nursery_id, status)` and reminders by due date.
- Prefer soft archiving for products referenced in orders; preserve historic order snapshots.
- Apply migrations and seed data; do not manually alter production tables through application requests.

## 8. API Outline

All endpoints under `/api/v1`. Responses use a consistent JSON shape and proper status codes.

| Method | Endpoint | Access / purpose |
|---|---|---|
| POST | `/auth/register` | Customer/nursery signup |
| POST | `/auth/login` | Login, create session |
| POST | `/auth/logout` | Revoke session |
| POST | `/auth/forgot-password` | Request reset token |
| POST | `/auth/reset-password` | Apply valid reset token |
| GET | `/plants` | Public search/filter/paginate |
| GET | `/plants/:id` | Public plant detail |
| GET/POST/DELETE | `/wishlist` | Customer wishlist |
| GET/POST/PATCH/DELETE | `/cart/items` | Customer cart |
| POST | `/orders` | Customer checkout, transactional |
| GET | `/orders` | Customer's orders |
| GET/POST/PATCH | `/garden` | Customer garden |
| GET/POST/PATCH | `/reminders` | Customer reminders |
| GET/POST/PATCH | `/nursery/plants` | Approved owner; own products only |
| GET/PATCH | `/nursery/order-items` | Approved owner; own fulfilment only |
| GET | `/nursery/reports` | Own nursery reports |
| GET/PATCH | `/admin/nurseries` | Nursery approval workflow |
| GET/PATCH | `/admin/users` | User management |
| GET/POST/PATCH | `/admin/categories` | Category management |
| GET | `/admin/reports` | Platform summaries |

Apply rate limits to authentication and contact forms. Add request IDs and predictable error codes; avoid leaking SQL errors or secrets.

## 9. UX / UI Requirements

### Brand direction

Botanical, refined, inviting, **minimal** and responsive. Product imagery and shopping functionality should stand out. Avoid a dashboard full of repetitive watering cards.

### Approved colour palette (green + cream inspiration)

| Token | Hex | Use |
|---|---|---|
| Primary green | `#5E8B6F` | Main CTAs, active highlights |
| Dark green | `#3E5F4A` | Headings, header accent, hover |
| Sage | `#A3B18A` | Secondary accents, subtle borders |
| Cream | `#F6F3ED` | Main page background |
| Light beige | `#EDE6DA` | Alternate background, surfaces |
| Earth brown | `#8D6E63` | Occasional accent |
| Deep text | `#2F3A33` | Body and heading text |
| White | `#FFFFFF` | Cards, forms, modals |

**Accessibility note:** Check WCAG AA contrast for each text/background combination; use darker text or green variants where needed. Do not rely on colour alone to communicate status.

### Typography & components

- **Inter** or **Poppins** with system-font fallback.
- Spacious sections, generous whitespace, consistent 8px spacing scale.
- Simple Bootstrap cards, searchable grids, clear form labels, status chips and pagination.
- Responsive navbar and dashboard sidebar; mobile menu must be usable with keyboard/touch.
- High-quality plant photography with descriptive `alt` text.
- Loading states, inline validation, useful empty states and confirmation screens.
- Accessible focus styles, semantic headings and minimum comfortable tap targets.

### Suggested homepage

Hero with plant imagery and "Find Your Next Plant" CTA → search/category chips → featured plants → why Leafy → nursery highlights → simple "How it works" → footer. My Garden is discoverable from the customer dashboard rather than dominating the homepage.

## 10. Non-functional Requirements

### Security (mandatory)

1. HTTPS in production; secure cookies and protection from session fixation.
2. Password hashing with bcrypt/Argon2id; no plaintext passwords or reset tokens.
3. Role-based authorization **plus resource ownership checks** at API/database boundary.
4. Parameterized MySQL queries; no raw string interpolation for SQL values.
5. Server-side validation and output encoding to reduce SQL injection and XSS risks.
6. CSRF protection for state-changing routes when using cookie authentication; configure CORS narrowly.
7. Rate limits and generic auth error messages; login/reset abuse prevention.
8. Strict upload type/size validation and safe object-storage paths; never execute uploads.
9. Environment variables for secrets, database credentials and API keys; `.env` never committed.
10. Audit admin actions, avoid exposing sensitive data in logs, set least-privilege DB credentials.
11. Restrict admin account provisioning; never ship default passwords.
12. Privacy policy, limited retention of customer details and secure handling of addresses/phone numbers.

### Scalability & reliability

- Node.js + Express on Vercel Functions; **stateless** request handlers.
- Hosted MySQL-compatible database reachable from Vercel; use connection pooling that respects provider limits.
- Persistent uploads go to object storage; **never assume a Vercel function's local filesystem persists**.
- Add indexes, pagination, bounded queries and query timeout handling.
- Preserve order consistency with transactions and database constraints.
- Use service/controller/repository separation for modular development.
- Deploy separate development/production environments and use repeatable migrations.
- Graceful 4xx/5xx error handling; monitor errors without logging secrets.

### Performance targets (targets, not guarantees)

- Main catalogue usable on a typical mobile connection, with optimized responsive images.
- Aim for LCP under 2.5s on representative pages and reasonable server/API latency under normal semester demo load.
- Paginate catalogue and use lazy loading for below-the-fold media.

### Testing

- Unit tests: price totals, stock rules, status transitions, reminder recurrence.
- API integration: auth, ownership, nursery approval, checkout transactions.
- End-to-end smoke tests: customer purchase, nursery fulfilment, admin approval and garden reminder.
- Responsive checks: mobile, tablet, desktop; keyboard navigation and form validation.

## 11. Deployment Architecture

```text
Browser (HTML + CSS + Vanilla JS + Bootstrap)
                |
                v
        Vercel deployment
   Node.js / Express API functions
                |
                v
   Hosted MySQL-compatible database

Images / uploads --> external object storage
```

**Important:** MySQL Workbench is an administrative GUI; it is **not** a production database host. Local MySQL can be used during development, but production requires a hosted database with secure connectivity and credentials configured as Vercel environment variables.

## 12. Proposed Project Structure

```text
leafy/
├── public/
│   ├── css/
│   ├── js/
│   ├── images/              # static site assets only
│   └── pages/               # HTML pages, if using multipage layout
├── src/
│   ├── routes/
│   ├── controllers/
│   ├── services/
│   ├── repositories/
│   ├── middleware/
│   ├── config/
│   └── app.js               # Express app, no hard-coded listen()
├── api/                     # Vercel entrypoint/adapter as required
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

**Note:** The precise Express/Vercel entrypoint depends on the chosen Vercel runtime configuration. Use Vercel's current supported Express pattern when implementing; do not rely on a long-running background server in production.

## 13. Acceptance Criteria / Definition of Done

- [ ] Signup/login/logout and password reset function; passwords are hashed.
- [ ] All three roles see correct dashboard and cannot access other roles' endpoints.
- [ ] Nursery remains `pending` until admin approval; pending sellers cannot publish.
- [ ] Approved owner can create/edit/archive **only its own** plant listings.
- [ ] Public catalogue search/filter/pagination works with real MySQL data.
- [ ] Customer wishlist and cart persist after refresh and login.
- [ ] Checkout calculates totals server-side and never sells above available stock.
- [ ] Customer sees only own orders; nursery sees only own order items.
- [ ] Order state changes follow permitted transitions and show history.
- [ ] My Garden entries and reminder creation/edit/completion persist in MySQL.
- [ ] Admin can approve nurseries, manage categories and see summary reports.
- [ ] Site works on mobile, tablet and desktop; forms have meaningful errors.
- [ ] Sensitive API routes reject unauthorized, forbidden and invalid requests.
- [ ] Production deployment works on Vercel with hosted MySQL; secrets stay private.
- [ ] Sample seeded data, screenshots, README and demo test accounts are documented **without exposing real credentials**.

## 14. Development Roadmap

| Phase | Deliverable | Key tests |
|---|---|---|
| 1 | Repo scaffolding, responsive design system, DB schema | Site builds; migrations work |
| 2 | Authentication + roles + nursery approval | Unauthorized access blocked |
| 3 | Catalogue, categories, search and seller product CRUD | Filter + ownership tests |
| 4 | Wishlist, cart, transactional checkout and orders | Stock + total calculations |
| 5 | Customer My Garden and reminders | Reminder CRUD + next date |
| 6 | Admin/seller reports, polish and security | Regression + responsive checks |
| 7 | Vercel deployment and demo preparation | Hosted DB + smoke tests |

**Workflow:** Implement one phase at a time → test it → fix errors → commit verified work to Git → move to the next phase.

## 15. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Multiple nursery items in one order | Track fulfilment per order item; scope seller data |
| Overselling plants | Transactional checkout + conditional stock updates |
| Vercel serverless file persistence | Use external object storage for uploads |
| Database connection exhaustion | Pool carefully; close leaked connections; use provider advice |
| Admin/seller data leakage | Central ownership middleware and negative authorization tests |
| Time constraints | Defer reviews, email and payment integrations until MVP is stable |
| Inaccurate plant care expectations | Show general guidance and user-customizable schedules |

## 16. Success Metrics (demo-focused)

- Three end-to-end roles demonstrated without manual database edits.
- Product listing → cart → checkout → seller fulfilment works from seeded data.
- All required operations survive a refresh because they use MySQL.
- Admin approvals change what nursery owners are permitted to do.
- Responsive presentation and clear, accessible workflows.
- No plaintext passwords, exposed secrets or unprotected admin routes.

## 17. Short Viva Description

> Leafy is a multi-vendor plant marketplace and personal plant-care web application. Customers can browse and order plants, save favourites, manage their own plant collection and set care reminders. Nursery owners manage listings and inventory, while administrators approve nurseries and oversee the platform. It uses HTML, CSS, JavaScript, Bootstrap, Node.js, Express and MySQL, and is designed for secure deployment on Vercel.

---

**Document note:** This file specifies the intended application; it does not claim that the website or code has already been implemented.
