# Phase 17 — Automatic Saving, Comparison and Sharing

## Setup
Use the same frontend and backend setup as Phase 16. Configure `MONGODB_URI` and `JWT_SECRET` in `server/.env`. The FASHN GPU worker must be running for real photo try-on generation.

## New flow
1. Sign in, open `/openwear`, select a person image and garment.
2. Keep **Automatically save** checked and generate a result.
3. Successful generated images up to 3 MB are sent to the authenticated `/api/gallery` endpoint. The gallery refreshes automatically.
4. Use the comparison slider to inspect the original against the result. Download or use native Share where supported.

## Limitations
- Images are stored in MongoDB, not external object storage.
- Automatic saving is opt-in (checkbox defaults on), requires a signed-in account, and is limited to 40 images/account.
- Decart video jobs and live WebRTC outputs are not automatically saved.
- Native file sharing depends on browser/device support; otherwise Share downloads the result.
- Do not upload private photos without consent.
