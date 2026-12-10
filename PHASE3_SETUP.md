# OpenWear Phase 3 — Hybrid Integration

## What works
- Existing MediaPipe camera-assisted 2D overlay (Phase 2)
- React upload UI for photorealistic try-on, with error handling
- Express API proxy with upload limits, CORS, rate limiting and safe server-side configuration
- FastAPI worker using FASHN VTON v1.5 once weights/dependencies are installed on a GPU machine
- Decart configuration status only: **live streaming not enabled**. A verified short-lived credential/session flow is required before implementing real-time Decart streaming.

## Start frontend
From project root: `npm install && npm run dev`.
Optional: copy `.env.example` to `.env`.

## Start Node API
`cd server && npm install` then copy `.env.example` to `.env`, then `npm run dev`.

## Start free open-source inference worker (GPU recommended)
1. `git clone https://github.com/fashn-AI/fashn-vton-1.5.git`
2. Create Python 3.10–3.12 environment; from cloned repo run `pip install -e .`.
3. Download weights: `python scripts/download_weights.py --weights-dir ./weights` (approximately 2GB).
4. Install worker dependencies: `pip install -r /path/to/DigitalWorld-main/vton-service/requirements.txt`.
5. Set `VTON_WEIGHTS_DIR` to the **absolute** downloaded weights folder path.
6. From project root: `uvicorn vton-service.app:app` is invalid due to hyphen. Instead `cd vton-service` and run `uvicorn app:app --host 127.0.0.1 --port 8000`.
7. Configure `server/.env`: `VTON_SERVICE_URL=http://127.0.0.1:8000`.

GPU inference is not free if you pay for cloud GPU hosting; local CPU inference can be very slow. No hosted AI credits are included. Test with clear full-body photos and flat-lay garment images.

## Decart
See https://docs.platform.decart.ai/models/realtime/video-editing . Decart SDK examples may use a browser API key, which is unsuitable for protecting a permanent secret. This project deliberately does **not** send the Decart key to the browser. Live mode remains disabled until your Decart account supports a verified short-lived credential provisioning flow (or another approved secure integration). Never use `VITE_DECART_API_KEY`.

## Security notes
This is a development starter. Add authentication, consent, image retention/deletion policy, CSRF safeguards as appropriate, and tighter limits before production. Person images are forwarded to your configured worker, not persisted by the provided API.
