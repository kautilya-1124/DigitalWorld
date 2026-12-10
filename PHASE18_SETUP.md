# Phase 18 — Security, Performance & Deployment

## Changes
- Helmet security headers, disabled X-Powered-By, restrictive CORS origin.
- Global 100 requests/minute rate limit, AI generation 6/minute, account endpoints 15/15 minutes.
- Upload file limits and generic upload errors.
- `/api/health` liveness and `/api/ready` MongoDB readiness endpoints.
- Vercel SPA rewrite configuration and Render deployment notes.

## Local setup
1. Copy `server/.env.example` to `server/.env`. Fill `MONGODB_URI`, a strong `JWT_SECRET`, and optionally `DECART_API_KEY` and `VTON_SERVICE_URL`. Never commit `.env`.
2. In `server/`, run `npm install && npm run dev`.
3. In project root, run `npm install && npm run typecheck && npm run build && npm run dev`.
4. Test `http://localhost:4000/api/health` and `/api/ready`.

## Deployment
Frontend on Vercel: root directory project root; build `npm run build`; output `dist`; configure `VITE_API_BASE_URL` only if the frontend actually reads it (inspect existing API client configuration). Update the frontend API URL to your deployed backend as needed.
Backend on Render: root directory `server`; build `npm install`; start `npm start`; add `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_ORIGIN` (exact Vercel origin), optional `DECART_API_KEY` and `VTON_SERVICE_URL`. Use a persistent paid instance if WebSockets must remain connected.
The FASHN GPU worker requires separate GPU-capable hosting; ordinary Render/Vercel instances will not run model inference. Configure HTTPS/WSS in production.

## Important remaining verification
This patch does not establish production readiness by itself. Validate authentication and authorization, CSRF/session design, actual Decart API compatibility, upload content signatures, image retention/privacy, transactional inventory, tests, and deployment secrets. Browser-side photo handling and stored images are sensitive user data.
