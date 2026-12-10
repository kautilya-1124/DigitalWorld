# DigitalWorld Seller Central

Independent seller workspace for DigitalWorld and FashionWorld.

## Windows PowerShell
From this directory:
```powershell
npm install
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (-not (Test-Path frontend/.env.local)) { Copy-Item frontend/.env.example frontend/.env.local }
Get-NetTCPConnection -LocalPort 3000,5000 -State Listen -ErrorAction SilentlyContinue
npm run dev
```
Open http://localhost:3000. API: http://localhost:5000/api/health.
The health API works before MongoDB is ready. Use `/api/health/live` for process liveness and `/api/health/ready` for service readiness. Readiness returns HTTP 503 when the required database or identity indexes are unavailable.
Use a Seller Central Atlas database user scoped to `digitalworld_seller_dev`. Store the URI in the existing backend environment file, URL-encode password characters, and use the approved Atlas network access settings. Run `npm run db:probe -w backend` to check connectivity and the effective database. The probe performs a ping without creating collections or indexes.

Merchant registration and recovery require `SMTP_URL` and `SMTP_FROM` for real delivery. Apply identity collections and indexes only to an approved database using `npm run db:prepare-identity -w backend -- --apply`, then restart the API. The command changes the configured database. Production requires an HTTPS frontend origin and an explicit database distinct from development.

Onboarding requires the approved terms URL and version plus an encryption key supplied through environment configuration. The schema command also prepares store collections and includes onboarding collections when onboarding is configured. To grant admin access, an operator can set `SELLER_ADMIN_USER_ID` to the verified account ID and run `npm run db:grant-admin -w backend -- --apply` against an approved database.

## Checks
```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```
See TESTING.md for the isolated browser workflow, PROGRESS.md for actual verification results, and BLOCKERS.md for integration status.

## Production preparation

See [the deployment runbook](deployment/README.md) for the container topology, environment template, readiness checks, database preparation, monitoring and release checklist. See [the recovery runbook](deployment/RECOVERY.md) for backups, restore rehearsal and rollback.

If the workspace has no Git metadata, initialize Git inside Seller Central after confirming the intended repository root. Review ignored files and the first staged diff for secrets before committing. Do not add a remote or push without approval.
