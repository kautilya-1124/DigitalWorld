# Phase 11 — Shared account + MongoDB commerce

1. `cd server && npm install`; copy `.env.example` to `.env` and configure `MONGODB_URI` and a random 32+ character `JWT_SECRET`.
2. Start backend: `npm run dev` from `server/`.
3. Start frontend: `npm install && npm run dev` from project root.
4. Register using `/signup` (8+ character password), log in, add products to cart, checkout, and open `/orders`.
5. Cart and orders are stored per authenticated user in MongoDB; product catalog prices are recalculated on the backend.

**Demo only:** Checkout collects card details in frontend but does not process payments. Do not enter real payment card details. Production deployment requires a payment processor, stronger session management, order inventory handling and authorization for Decart endpoints. Server-side catalog is a snapshot generated from `src/data/products.ts`; regenerate it when catalog prices change.

The OpenWear account panel uses the same session token; sign in using the main login to reuse it. Decart streaming and model inference still require separate credentials and validation.
