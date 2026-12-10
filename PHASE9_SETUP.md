# Phase 9 — Garment reference and saved presets

1. Run `npm install && npm run dev` in project root.
2. Run `cd server && npm install && npm run dev` in a second terminal.
3. Copy `server/.env.example` to `server/.env`; set `DECART_API_KEY` locally. Do not commit it.
4. Open `/openwear`. In Decart video try-on, upload garment image and video; preview the garment, edit prompt, and save outfit presets.
5. Presets store only name and prompt in browser localStorage, not garment images or user profiles. Re-select files before submission.
6. Batch model defaults to `lucy-vton-3.6`; set `DECART_BATCH_MODEL` if your Decart account supports a different batch model ID.

## Limitations
- Real Decart requests, frontend production build, and GPU inference have not been verified in this environment.
- The Phase 8 legacy WebRTC relay remains experimental, not a verified Lucy 3.6 live session.
- MongoDB Atlas, authenticated saved looks, and image persistence are not included in Phase 9.
- Decart API credits may be charged when submitting a job.
