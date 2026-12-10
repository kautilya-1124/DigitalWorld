# Phase 20 — Final QA checkpoint

## What was actually verified
- Extracted Phase 19 source archive and reviewed project structure.
- Attempted `npm ci` in this environment; installation timed out. Therefore frontend typecheck, lint and production build remain **unverified**.
- Added `npm run audit:phase20` for repeatable local structural, environment-file, backend syntax, and (when dependencies are installed) frontend build checks.
- No real MongoDB, Decart, camera, or GPU credentials were used; those integrations remain **unverified**.

## Windows PowerShell quick start
From the extracted `DigitalWorld-main` folder:

```powershell
npm ci
npm run audit:phase20
```

If npm installation fails, inspect the error before running audit again. Do not use `--force` to hide incompatible dependencies.

In a second terminal:

```powershell
cd server
npm install
Copy-Item .env.example .env
# Edit server/.env locally; never commit secrets
npm run dev
```

In the frontend terminal:

```powershell
npm run dev
```

## Manual acceptance checklist
- [ ] Register, sign in, sign out; confirm protected routes deny unauthenticated access.
- [ ] Confirm customer cannot call admin-only endpoints.
- [ ] Create/edit/archive a product; verify storefront reflects changes.
- [ ] Verify prices and inventory are enforced on the server, including simultaneous checkout attempts.
- [ ] Test OpenWear garment selection, photo upload, MediaPipe permissions and camera denial.
- [ ] Test FASHN inference with configured GPU worker and inspect generated output.
- [ ] Test Decart batch video and live WebRTC independently using valid credentials and monitor credits.
- [ ] Verify saved looks and image history are scoped to the signed-in user.
- [ ] Test error messages, mobile layout, file limits and deletion.
- [ ] Re-run `npm run audit:phase20` with all PASS before final submission.

## Honest submission status
This is a test-enabled source package, **not** a verified production-ready release. The college rubric must be validated against the running application, not merely source-file presence.
