# Phase 15 — Catalog-to-AI fitting integration

## Included
- Selected fashion product from `/openwear?product=<id>` is passed into the photo AI fitting component.
- **Use product image** fetches the catalog image in the browser and loads it into the existing FASHN photo try-on form. If image hosting disallows CORS, use the manual garment-image upload.
- **Save cloud preset** saves the selected product name and reference text to the existing JWT-protected MongoDB saved-looks API. It does **not** upload/store the generated image.
- **Add to cart** for selected fashion product (client-side stock display); checkout must still validate inventory server-side.
- Existing Decart batch-video upload, job tracking, and WebRTC beta code are retained. Decart does **not** automatically receive the catalog garment image in this phase.

## Setup
1. Configure `server/.env` with MongoDB URI, JWT secret, and optionally Decart API key. Do not expose credentials in Vite env variables.
2. Run `npm install && npm run dev` in `server/` and in project root in separate terminals.
3. Open a fashion product and click **Try in OpenWear**.
4. Under **Hybrid AI fitting**, click **Use product image**; upload a person photo and run **Generate realistic try-on** (requires configured GPU FASHN worker).
5. Sign in to use **Save cloud preset**. Use **Add to cart** to add selected product.

## Limitations
- Browser cross-origin restrictions can prevent catalog images from being loaded into the photo model.
- No verified Decart API call, MongoDB connection, GPU inference, or complete frontend build in this environment.
- Realistic sizing/fit is not guaranteed.
