# Phase 12 — Admin Product & Order Management

## What changed
- `CatalogProduct` Mongoose schema and admin-only product create/list/update/archive endpoints.
- Admin-only order list and status updates.
- `/api/catalog/products` public endpoint lists active MongoDB products.
- `/admin` React dashboard with form validation and error messages.
- `User.role` defaults to `customer`. Registering cannot grant admin privileges.
- Existing storefront static products and legacy order price catalog remain unchanged. MongoDB admin products are NOT yet wired into storefront checkout. This is an intentional scope boundary to avoid client-controlled pricing.

## Setup
1. Configure `server/.env` with `MONGODB_URI`, a 32+ character `JWT_SECRET`, `FRONTEND_ORIGIN`, and optional `DECART_API_KEY`.
2. From `server`: `npm install` then `npm run dev`.
3. From project root: `npm install` then `npm run dev`.
4. Register a normal account through Signup.
5. Stop the backend, run `npm run promote-admin -- your-registered-email@example.com` inside `server` (with database access), then restart backend.
6. Sign out and sign back in for a fresh session; open `/admin`.

## Endpoints
- GET `/api/catalog/products` — public active MongoDB products.
- GET/POST `/api/admin/products` — admin only.
- PATCH/DELETE `/api/admin/products/:id` — admin only; DELETE archives instead of destroying.
- GET `/api/admin/orders` — admin only.
- PATCH `/api/admin/orders/:id/status` — admin only; allowed: demo-confirmed, processing, shipped, delivered, cancelled.

## Security notes
- Do not put JWT_SECRET, MONGODB_URI, or DECART_API_KEY in VITE_ variables or source control.
- Backend validates JWT and checks current role in MongoDB on each admin request.
- This is a development implementation: before production add audit logging, strict product image URL policy, inventory consistency, payment reconciliation, and stronger rate limits.
- Phase 12 admin products are a separate MongoDB catalog until the storefront and server-side checkout catalog are migrated together.
