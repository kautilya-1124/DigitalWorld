# Phase 7 — Live Studio and Decart WebRTC readiness

## Included
- Live local webcam preview with start/stop and track cleanup.
- Look selection and editable prompt preparation.
- Server readiness status, without exposing `DECART_API_KEY`.
- Existing MediaPipe, photo try-on, Decart video jobs and download UI remain.

## Important limitation
This is **not** a functioning Decart realtime AI stream. Decart's published realtime SDK examples use an API key in the browser. Do not place a permanent Decart API key in frontend code, `VITE_*`, localStorage or URLs. Before connecting realtime, obtain a documented browser-safe ephemeral credential flow from Decart or implement a verified secure signalling proxy. This package does not invent a token endpoint or expose your key.

## Run
1. In project root: `npm install && npm run dev`.
2. In `server`: `npm install`; copy `.env.example` to `.env`; set `DECART_API_KEY` only in the server file; run `npm run dev`.
3. Visit `/openwear`, scroll to **OpenWear Live Studio** and allow camera permissions on localhost/HTTPS.
4. Use existing Decart video try-on for API-backed processing.

## Testing
A browser camera permission and actual Decart account integration must be tested on your machine. Decart video generation may consume credits.

Documentation: https://docs.platform.decart.ai/models/realtime/video-editing
