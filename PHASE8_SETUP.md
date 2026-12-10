# OpenWear Phase 8 — Live Decart WebRTC (beta)

1. In `server`, run `npm install` to install `ws`.
2. Create `server/.env` from `.env.example` and set `DECART_API_KEY=...`, `FRONTEND_ORIGIN=http://localhost:5173`, and `PORT=4000`. Never commit `.env`.
3. Run `npm run dev` in `server`, then `npm install && npm run dev` in project root.
4. Open `/openwear`, scroll to Phase 8, and select **Start live AI**. Approve camera permission.
5. Use **Apply look** to send a clothing instruction; **Stop & disconnect** to end streaming.

## Limitations and security
- Backend proxies WebSocket signaling; Decart API key stays server-side. Camera media is WebRTC streamed to Decart.
- Prototype access control: only exact FRONTEND_ORIGIN allowed, maximum 2 concurrent connections, five-minute cap. Before public deployment add authenticated users, CSRF/session protection, rate limits and credit quotas. Origin checks alone are not user authentication.
- The live endpoint uses Decart's documented `api3.decart.ai` Lucy 2.1 signaling example; verify protocol compatibility with your account before relying on it.
- This is prompt-based realtime video editing, not guaranteed garment-accurate virtual try-on.
- No live API call was executed; Decart charges may apply.
