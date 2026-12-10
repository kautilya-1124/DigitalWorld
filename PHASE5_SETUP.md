# OpenWear Phase 5 — Decart Queue Status and Video Result

This extends Phase 4. It adds status polling (every 5 seconds), manual job lookup, completed video preview, and download through the Express backend.

## Run
1. Copy `server/.env.example` to `server/.env`, set `DECART_API_KEY` privately.
2. Run `npm install && npm run dev` in the project root.
3. Run `npm install && npm run dev` in `server/`.
4. Open `/openwear`, submit a person video and garment image, and wait for the job to complete.
5. Click **Load generated video** to preview and download. Existing job IDs can be pasted for lookup.

## Important
- Decart job submission can consume paid credits. Never repeat a submission just because status is slow; use the job ID.
- No real Decart account was available for integration testing. Confirm model entitlement and response shape with your account.
- This is a local development prototype. Before public deployment, enforce user authentication, job ownership, usage limits, and private video access; currently any caller who knows a job ID could access that job through the proxy.
- Live WebRTC is **not** included. Do not expose your permanent API key in the frontend.
- Docs: https://docs.platform.decart.ai/api-reference/lucy-21-vton
