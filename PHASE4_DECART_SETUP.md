# OpenWear Phase 4: Decart Lucy video virtual try-on

This phase adds a **server-side video-job integration** with Decart Lucy 2.1 VTON. It does **not** implement live WebRTC fitting. The permanent Decart key is never sent to the browser.

1. Copy `server/.env.example` to `server/.env`.
2. Put your real key in `DECART_API_KEY=` inside `server/.env` (never in `VITE_*`, Git, or chat).
3. In one terminal run `npm install && npm run dev` from the project root.
4. In another terminal run `cd server && npm install && npm run dev`.
5. Open `/openwear`, scroll to **Decart AI · Video Virtual Try-On**, upload an MP4/WebM person video and a garment reference image, and submit.
6. Inspect the job response. Video rendering can be asynchronous; this UI does not yet poll for completion or display the final rendered video.

**Important:** The Decart endpoint is chargeable and may require account permissions. API job behavior and accepted media depend on the current Decart model. The backend uses the documented POST `/v1/jobs/lucy-2.1-vton` multipart API. For live camera fitting, a separate WebRTC implementation and a verified safe credential/session provisioning flow are needed; do not embed the permanent API key in the browser.

**Security before public deployment:** Add application authentication, per-user quota, stronger media verification, and an allowlisted production CORS origin. The current endpoint is intended for local development only.

Docs: https://docs.platform.decart.ai/api-reference/lucy-21-vton
