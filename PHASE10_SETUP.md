# OpenWear Phase 10 — MongoDB Cloud Wardrobe

1. Create a MongoDB Atlas cluster, database user and allowed network access. Copy its connection URI.
2. In `server/`, copy `.env.example` to `.env`. Set `MONGODB_URI` and a random `JWT_SECRET` (32+ characters). Keep `DECART_API_KEY` if using Decart.
3. Run `cd server && npm install && npm run dev` (requires Node.js 20+).
4. In another terminal run `npm install && npm run dev` from the project root.
5. Open `/openwear` and find **OpenWear Cloud Wardrobe**. Register, sign in, save and delete presets.

Account routes: POST `/api/account/auth/register`, POST `/api/account/auth/login`, GET `/api/account/auth/me`; JWT-protected GET/POST `/api/account/looks`, DELETE `/api/account/looks/:id`.

This is a separate OpenWear account flow. The pre-existing DigitalWorld demo login remains unchanged. Saved looks store only names/prompts, not images or video. Production hardening should use HttpOnly cookies, CSRF protection, stricter validation, account recovery and HTTPS. Decart live API integration is still beta/unverified.
