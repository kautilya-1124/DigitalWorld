# Phase 23 — Digital World + Fashion World dual storefront

## Routes
- `/` — default blue Digital World storefront
- `/fashion` — pink/purple Fashion World storefront
- `/product/f1` to `/product/f6` — fashion product details with size selector and Live View button
- `/openwear` — existing OpenWear fitting studio
- `/digital/classic` — previous DigitalWorld homepage, preserved
- `/products`, `/cart`, `/wishlist`, `/login`, `/orders`, `/admin` — existing app routes

## Implemented UI behaviors
- Header switches branding, search target, navigation and colors by world.
- Digital World product categories and deal cards link to existing catalog.
- Fashion World category/filter buttons, product details, wishlist, add to cart, and floating OpenWear camera panel are wired.
- Garment upload and drag/drop select an image. Camera preview requires browser permission and localhost/HTTPS.
- Both storefronts use the existing shared React StoreContext.

## Important limitations
- The uploaded references are mockups, not individual product photography assets. This build uses image URLs and CSS for a similar layout, not a pixel-perfect reproduction.
- Camera preview does not automatically render realistic clothing on a person. The full AI inference flow requires properly configured and tested external services.
- Fashion demo products are local sample products. Cloud product/catalog sync, payments, real orders and Decart need their respective backend configuration and live testing.
- The Fashion 'Kids', 'Footwear', and 'Accessories' categories are visible entry points, but the local sample catalog has no dedicated products for these categories yet.
- Frontend dependency installation could not complete in this build environment, so `npm run typecheck` and `npm run build` are not verified here.

## Run on Windows
```powershell
npm install
npm run typecheck
npm run build
$env:NODE_OPTIONS="--max-old-space-size=2048"
npm run dev
```

Backend (separate terminal):
```powershell
cd server
npm install
npm run dev
```

Put MongoDB, JWT and Decart credentials only in `server/.env` (see `server/.env.example`). Never commit the secrets.
