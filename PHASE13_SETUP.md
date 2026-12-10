# Phase 13: Dynamic Catalog & Inventory

## Setup
1. Configure `server/.env` with `MONGODB_URI`, `JWT_SECRET`, and optional `DECART_API_KEY`.
2. Start `cd server && npm install && npm run dev`.
3. Start frontend from root: `npm install && npm run dev`.
4. Promote an admin account using the Phase 12 instructions. Add a product at `/admin`.
5. Open `/products` and verify the new product, search/filter it, open details, add to cart, and checkout while signed in.

## Design notes
- Admin-created products use IDs `db_<MongoDB ObjectId>`; static sample catalog remains available.
- Dynamic products are read from `/api/catalog/products`; checkout prices come from MongoDB, not the browser.
- Checkout uses a MongoDB transaction to decrement dynamic stock atomically and create the order. Atlas replica set support is required.
- Static sample products still use the Phase 11 server price catalog and do not have MongoDB inventory tracking.
- Frontend catalog fallback shows static products if the API is unavailable.
- Existing MediaPipe, Decart and FASHN integrations are preserved, not end-to-end validated in this phase.
- Test checkout with demo data only. Payment processing is not implemented.
