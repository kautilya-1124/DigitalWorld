# Phase 14 — OpenWear Fashion Catalog Integration

## Added
- Dynamic clothing products from MongoDB catalog appear in the OpenWear fitting room.
- Clothing product details have a **Try in OpenWear** link, carrying the product ID in the URL.
- Selecting or dragging a clothing product displays its image in the existing 2D overlay fitting room.
- Existing demo garments, MediaPipe, Decart and photo try-on components are preserved.

## Setup
1. Configure `server/.env` for MongoDB and optionally Decart (never expose API keys in Vite variables).
2. Start backend: `cd server && npm install && npm run dev`.
3. Start frontend from project root: `npm install && npm run dev`.
4. Add an active clothing product in `/admin` with a valid image URL, category `fashion`, `clothing`, `shirt`, `jacket`, `dress`, etc.
5. Open product details, click **Try in OpenWear**, then drag or select the product in the fitting room.

## Limitations
- Clothing category detection uses an explicit allowlist; other category names may require extending `src/lib/fashion.ts`.
- Product images are conventional photos and may include backgrounds; they do not automatically become transparent garment masks.
- The 2D overlay is not a true AI-generated fit or sizing prediction. Existing Decart and FASHN panels are separate; selected catalog image is not automatically passed into those workflows.
- Cloud catalog requires a running backend. Cross-origin image hosts may block canvas PNG export.
- End-to-end tests with MongoDB, Decart and GPU inference have not been performed.
