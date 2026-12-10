# OpenWear Phase 6 — camera capture to Decart video jobs

1. In the project root run `npm install` and `npm run dev`.
2. In another terminal run `cd server`, `npm install`, and `npm run dev`.
3. Copy `server/.env.example` to `server/.env`; set `DECART_API_KEY` **only on the server**. Never commit it.
4. Open `/openwear`, find the Decart section, start camera, record a short clip, select a garment image and submit. Job status and video playback remain available.

## Security and feature limits

- Camera capture uses MediaRecorder in the browser and requires localhost or HTTPS and permission.
- The live preview is raw camera footage; AI processing is an asynchronous Decart video job.
- Decart realtime WebRTC is **not** enabled: current public examples pass an API key to the browser. Do not expose a permanent key. A verified scoped/ephemeral credential mechanism or authenticated signaling proxy is needed first.
- Decart API credits may be charged. Real Decart processing has not been tested without the user's key.
