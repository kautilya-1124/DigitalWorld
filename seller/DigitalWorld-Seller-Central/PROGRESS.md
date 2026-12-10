# Progress

## Verified starting point

- Phase 01 and 02 provide workspace setup, dashboard navigation, theme settings, and unavailable-data states.
- Initial audit found HTTP 200 on port 3000 and no listener on port 5000. Both workspaces type-checked. Frontend lint passed with a legacy override.
- Atlas connectivity was unverified. No business records, database models, automated tests, or production build verification were present.

## Milestone 00 and Phase 03

- Added the root ESLint flat configuration, workspace scripts, port preflight, separate production build output, safe setup instructions, structured logging, JSON errors, and liveness and readiness. Existing PostCSS configuration and the global CSS TypeScript declaration remain in use.
- Updated PostCSS to 8.5.33 via the root override and upgraded Zod to address the initial advisory scan. Initial scan reported three findings including a Next.js transitive finding. Post-update scan is pending.
- Merchant identity routes, models, mail boundary, session helpers, and operator schema job are under `backend/src`. Protected dashboard and account routes, account components, and the same-origin API rewrite are under `frontend`. Vitest and Playwright suites use a disposable loopback MongoDB replica set and an injected mail fixture.
- `npm run typecheck` passed for the Phase 03 tree. The Phase 03 `npm run test` run passed 6 tests across two files. `npm run build` passed for both workspaces. The first build emitted Next's built-in lint detection warning, so the root build now runs the same root ESLint command as the standalone lint check and disables the duplicate Next lint invocation.
- The production Playwright run passed the registration, verification, login, dashboard, persisted theme, responsive navigation, and logout flow. Protected deep links redirected signed-out users. The test recorded no hydration errors.
- `npm run db:probe -w backend` returned `MongoServerError` code `8000`. Live Atlas and SMTP remain unverified. See BLOCKERS.md.

## Phase 04

- Added the encrypted onboarding model, seller and admin API routes, upload validation, revision checks, terms acceptance, status history, admin provisioning job, and onboarding and review components.
- The combined Phase 04 typecheck, lint, 8-test API suite, and production build passed. Tests cover two merchant identities, admin authorization, encrypted storage, document access, rejection, resubmission, and approval. The expanded browser test is pending against the latest build.

## Phases 05 and 06

- Added store and invitation schemas, approval-gated store creation, public storefronts, bounded image uploads, private preview, staff invitation and role management, and account profile editing.
- Implemented listing drafts, marketplace/category validation, images, OpenWear metadata, admin decisions, publishing, archiving/restoring, duplication, scoped filters, and JSON bulk operations. Video uploads require an approved media provider.
- Latest typecheck and lint passed for Phase 06. After isolating the test app per scenario to keep rate limiting enabled, `npm run test` passed 10 tests. The subsequent production build compiled and was checking types when Phase 07 work began.

## Phases 07 and 08

- Added variant and warehouse models, adjustment history, integer stock and pricing, idempotent adjustment batches, and transactional reservation, release, commit, and expiry. Added variant and inventory dashboard components.
- Inventory integration tests passed concurrent reservation, oversell rejection, duplicate adjustment handling, and stock release. The Socket.IO tests passed cookie authentication, origin checks, merchant-specific delivery, and revalidation after membership revocation.

## Phases 09 and 10

- Added authenticated storefront ingestion, checkout idempotency, merchant and currency splitting, encrypted recipient data, seller actions, CSV export, and a dashboard order feed.
- Phase 09 typecheck, lint, and 13 API tests passed. The build began compiling the new Phase 10 source and found nullable warehouse addresses in the label route. Fixed the guard and scheduled the combined build.
- Implemented warehouse shipment records, seller-reported statuses, shipping methods and rates, and address labels. Automatic courier bookings and tracking require a verified provider.
- The combined Phase 10 typecheck, lint, 13 tests across 6 files, and production build passed. The expanded Playwright run timed out while setting up its browser page. The earlier Phase 03 browser flow passed.

## Phase 11

- Wired the raw Razorpay webhook before the JSON parser. Added account configuration validation, explicit payment index preparation, merchant payment history, and an admin view for reconciliation exceptions. Changes are under `backend/src/routes/payments.ts`, `backend/src/services/payments.ts`, `backend/src/models/payment.ts`, `frontend/src/components/merchant-payments.tsx`, and `frontend/src/components/payment-reconciliation.tsx`.
- Focused order and payment tests passed for invalid signatures and wrong accounts, digital checkout amount mismatches, unmatched events retried after linkage, duplicate deliveries, out-of-order authorization, and refund deduplication. The dependency audit reported zero findings.
- Root typecheck, lint, 16 automated tests, and both production builds passed. The expanded browser run remains unverified. Attempts encountered a Next.js native out-of-memory error and a MongoDB fixture startup timeout. A normal-JIT retry reached product editing, where a category selector timed out. The selector is now scoped to the editor, and the follow-up run did not return a result.
- Live Razorpay verification, courier integration, Atlas, email delivery, and outgoing financial operations remain pending.

## Phase 12

- Added a unit-tested calculator for integer minor-unit commission and deductions. Its policy precedence is merchant override, category policy, then marketplace policy. Commission rounds half up per line.
- Added append-only earnings and reversal entries, versioned commission policies, explicit administrator posting, and paginated statements in the Payments dashboard. Main files are `backend/src/models/settlement.ts`, `backend/src/services/settlement-ledger.ts`, `backend/src/routes/settlements.ts`, and `frontend/src/components/settlement-statement.tsx`.
- Root type check, lint, all 16 automated tests, and both production builds passed. Coverage includes concurrent earnings replay, admin authorization, cross-merchant denial, and a partial refund followed by a full refund. The targeted settlement statement Playwright test passed against the production build using an isolated merchant fixture. The expanded browser suite was outside that run.
- Partial refunds still require per-order allocation review. Outgoing payouts require approved provider configuration. Orders without a category recorded at checkout require reconciliation before posting.
- Next implementation task is Phase 13 return requests and allocation of verified refunds to seller orders.

## Phase 13

- Added one return case per seller order, merchant review and receipt, admin lookup and allocation of signed provider refunds, and refund allocation rows in merchant statements. See `backend/src/routes/returns.ts`, `backend/src/services/returns.ts`, `frontend/src/components/order-return.tsx`, and `frontend/src/components/refund-allocation.tsx`.
- A full checkout refund credits only the gross and commission remaining after earlier allocations. Partial allocations credit commission proportionally on a cumulative basis. The workflow records receipts and financial adjustments. It does not send money, schedule a return shipment, or restock inventory.
- Type check, lint, all 16 automated tests, both production builds, and the targeted settlement and return Playwright test passed. Fixtures cover eligibility, role and merchant boundaries, concurrent replays, allocation totals, and a subsequent full refund. The full browser suite was outside this run.
- Next implementation task is merchant reporting using authoritative order, payment, and settlement data.

## Phase 14

- Added merchant performance reporting to Analytics and linked it from the overview. It includes inclusive UTC date filters, a daily breakdown, currency-specific totals, and CSV export. Main files are `backend/src/services/reporting.ts`, `backend/src/routes/reporting.ts`, and `frontend/src/components/merchant-reporting.tsx`.
- Orders use placement dates and current fulfillment status for delivered counts. Verified captures use the date the capture was recorded. Ledger activity uses posting dates. Settlements include allocated refunds and remaining full-refund reversals. Currency totals use integer strings to retain precision.
- Added query indexes for order, capture, ledger, and allocation dates. The database preparation job can create them on an authorized database.
- The first type check found ES2020 BigInt literals in the frontend, which targets ES2017. Updated the formatter to preserve exact amounts without those literals and restarted verification.
- Type check, lint, all 17 automated tests, and both production builds passed. A focused integration rerun verified the merchant's share of a multi-vendor capture, exact large totals, currency separation, and UTC date boundaries. The targeted browser test passed, including CSV download, keyboard focus, date filtering, and layout at 320px, 768px, 1024px, and 1440px. The full browser suite was outside this run.
- Next implementation task is merchant communications.

## Phase 15

- Added order conversations and an inbox in the merchant dashboard. Members can post replies, load earlier messages, and mark a conversation read through the last displayed message. Buyer messages publish the existing merchant-scoped notification event.
- The storefront API uses the existing service token and verifies the exact checkout reference and seller order. The storefront is responsible for customer authentication and checkout authorization. Message bodies use the order encryption key. Replies are stored for storefront retrieval.
- New message collection indexes can be prepared with the existing database preparation job on an authorized database. Main files are `backend/src/routes/messages.ts`, `backend/src/services/messages.ts`, `frontend/src/components/merchant-messages.tsx`, and `frontend/src/components/order-messages.tsx`.
- Type check, lint, all 18 automated tests, and both production builds passed. The targeted browser check passed for posting a merchant reply, customer message intake, inbox display, and marking messages read. A first browser attempt timed out starting the local MongoDB fixture. The retry passed with a longer startup allowance. The full browser suite was outside this run.
- Next implementation task is merchant promotions.

## Phase 16

- Added merchant campaign creation and activation in Marketing. Campaigns support percentage or fixed discounts, optional coupon codes and usage caps, schedules, minimum eligible subtotals, and product or category targets. Campaign analytics show committed order redemptions and total discounts by campaign currency.
- Added a storefront quote endpoint and checkout validation. One campaign applies per merchant and currency. A valid coupon takes precedence. Otherwise, the greatest automatic discount wins and the lowest campaign ID breaks ties. Order snapshots, stock reservations, and redemptions commit together. Payment linkage and settlement commissions use the discounted order amounts. Existing storefront clients can continue to submit base-price orders.
- Type check, lint, all 19 automated tests, and both production builds passed. The focused promotions API rerun also verified a signed capture and the discounted gross and commission in a posted settlement.
- All three production-build Playwright cases passed. The promotion case created a product coupon, submitted a quoted checkout, and verified the redemption and discount in Marketing at phone, tablet, and desktop widths. The existing live notification check passed after the production WebSocket path was corrected. Each browser case uses a separate API instance and rate-limit state.
- Production enablement requires applying the new promotion indexes to an authorized database and adopting the quote flow in the customer storefront. The API contract is documented in API_CONTRACTS.md and INTEGRATION.md.
- Next implementation task is the Phase 17 merchant assistant. Start with merchant authorization, the provider adapter, and the data policy for external requests.

## Phase 17

- Added the Assistant dashboard and owner/manager-scoped API. Supported questions cover low-stock positions, placed orders, verified captures, posted settlements, and seller workflows. Answers use merchant-owned data and the existing performance report. Financial periods use inclusive UTC dates.
- Added the listing-draft adapter contract for titles, descriptions, SEO, and category suggestions. It receives a limited catalog field set and validates output against the marketplace taxonomy. Live generation requires a provider, credentials, and an approved data policy. Image improvement and review summaries remain unavailable pending their provider or source.
- Type check, lint, both production builds, and all 20 automated tests passed. A focused two-test rerun verified merchant isolation, the listing-draft contract using a local test adapter, and the assistant's captured payment and settlement totals after a discounted checkout.
- All three production-build Playwright tests passed. The assistant browser flow verified the provider configuration state and showed the inventory reservation and sales amount from an actual local checkout. The sales answer remained usable at 320 px.
- Next independent milestone is Phase 18 price comparison. Start by confirming the existing SerpAPI integration contract and its approved data access before enabling a live provider.

## Phase 18

- Added the Pricing dashboard and merchant owner/manager API. Comparison requires a checksum-valid GTIN, product brand, and a model specification. Matches check the saved variant attributes, currency, and condition. Duplicate entries are merged, and contradictory prices for the same offer are excluded. Pricing references compare the merchant item only when the saved condition matches.
- Added merchant-scoped offer observations with expiry, condition-specific history, notifications when the observed lowest price changes, and a durable monthly provider budget. The app reuses fresh observations and coordinates in-flight requests across API instances. Searches run on merchant request.
- Type check, lint, both production builds, and all 21 automated tests passed. The focused pricing API test verified matching, conflicting-offer rejection, tenant isolation, cache reuse, search locking, budget enforcement, history, and notification records with an isolated provider fixture. Run logs are under `.test-artifacts/phase18-*.log`.
- All three production-build Playwright tests passed. The pricing case verified the source link, observed price and history, price difference, and the layout at 320 px with a 129-character SKU.
- The upstream SerpAPI integration contract remains pending. Live enablement requires an approved provider with authoritative match evidence, credentials, retention terms, and authorized database index preparation.
- Next independent task is Phase 19 administration. Extend the existing admin-only review routes and begin with revision-checked merchant suspension, reactivation, and an audit trail. Preserve the existing KYC, product moderation, and merchant access checks.

## Phase 19

- Expanded the protected Review workspace with a merchant directory, revision-checked suspension and reactivation, return oversight, and an order-linked dispute queue. Existing KYC, product review, and payment reconciliation remain available in the workspace.
- Added immutable commission policy management, registration and category controls, platform counts and service health, an administrative audit trail, and recent denied-login monitoring. The domain operations and audit records commit together.
- Type check, lint, both production builds, and all 22 automated tests passed. The admin API regression covers concurrent merchant status changes, access and public visibility after suspension, restoration, settings enforcement, dispute transitions, policy reads, and audit entries. Verification uses a separate production build and fixture ports to keep the local preview running.
- The three existing Playwright scenarios passed in the full run. The new administrator case initially timed out while opening the merchant directory. A focused rerun waited for the directory tab to become active and passed role enforcement, suspension, reactivation, registration settings, and 320 px audit layout. A focused API rerun also verified persisted denied-login monitoring.
- Prepare the administration collections and indexes on an authorized database before enabling the new platform controls. The existing operator workflow grants administrator access.
- Next independent milestone is Phase 20 security and performance. Start with threat review, rate-limit and indexing behavior, and measurements of the existing critical flows.

## Phase 20

- Added the defensive review in SECURITY.md. Tightened credentialed CORS, API cache and encoding rules, response headers, image structure and dimension validation, and dashboard error recovery. Separated webhook and general API request limits.
- Added optional Mongo-backed authentication limits with HMAC identifiers, TTL expiry, and fail-closed behavior. Added optional query indexes, catalog execution budgets, bounded Mongo pool waits, and shutdown readiness and drain handling.
- Type check, lint, both production builds, and all 26 automated tests passed. The shared sign-in test used two API instances. In the disposable membership fixture, the indexed lookup examined one document versus at least 251 using the `_id` index baseline. A generated, valid JPEG passed upload validation. The dependency audit completed with zero reported advisories.
- All four production-build Playwright cases passed, including frontend header assertions and the prior merchant, administration, returns, messaging, analytics, promotion, assistant, and pricing flows.
- Existing configurations use in-memory auth limits by default. Shared limits and the performance indexes require approved database preparation. Production ingress behavior and load measurements remain to be verified in the authorized environment.
- Next milestone is Phase 21 automated testing. Extend coverage across the full merchant workflow and record the verification status of each live integration boundary.

## Phase 21

- Added frontend unit checks for exact currency rendering, request cancellation, cache settings, and JSON and non-JSON failures. Added a registration component check with keyboard interaction and scoped axe scans at 320 and 1440 px.
- Added a production-build browser case from verified registration and KYC approval through actual listing publication, stock reservation, paid checkout replay, manual delivery, ledger posting, signed local refund intake, allocation replay, and reporting. The seller and administrator use separate API and browser sessions.
- The catalog contract stores specifications as `{ name, value }`. Corrected Pricing to use that schema and updated the browser and API fixtures to use the real field names.
- Type check, lint, both production builds, and all 29 Vitest cases passed. Test coverage and the remaining live verification boundaries are in TESTING.md.
- The initial Playwright run passed three of six cases. Corrected the login navigation wait, scoped the form alert locator, and filled the store fixture's required publication fields. Both new cases passed the focused rerun, then all six Playwright cases passed together against the production build. Results are saved under `.test-artifacts/phase21-*.log`.
- Next independent milestone is Phase 22 DigitalWorld integration. Confirm the authorized storefront contract and keep provider verification separate from disposable test infrastructure.

## Phase 22

- Added versioned Seller Central entry links and an authenticated, paginated marketplace catalog feed. The storefront contract documents public store, image, variant, price, availability, and OpenWear metadata reads.
- Added a checkout snapshot with seller-specific fulfillment, provider payment, shipment, and return status. Conditional requests returned `304` for unchanged state and `200` after delivery. The snapshot exposes checkout status while preserving the privacy of recipient records and seller notes.
- Added delivered-purchase product ratings and published aggregates. Concurrent identical submissions produced one rating and one replay. A different retry value and a pre-delivery submission were rejected.
- Type checking, workspace lint, both production builds, 29 Vitest cases, and 6 production-build Playwright cases passed. The API and browser tests used disposable replica sets. Results are recorded under `.test-artifacts/phase22-*.log`.
- Live storefront and OpenWear integration, customer return submission, and durable outbound notifications remain pending. The consumer handoff and authorization boundary are documented in INTEGRATION.md. Rating indexes still need to be prepared on the authorized target database before enabling ratings there.
- Next milestone is Phase 23 production deployment preparation. Prepare environment templates, containers, CI, health and monitoring, migration, backup and recovery, rollback, and release procedures.

## Phase 23

- Prepared separate non-root frontend and API images, loopback-only Compose bindings, a production environment template, and a single-hop nginx TLS ingress template for HTTPS, API traffic, and merchant WebSockets.
- Added a GitHub Actions workflow for type checking, lint, automated tests, production builds, Chromium, and container smoke checks. Its container job covers startup without a database and index preparation and readiness with a disposable MongoDB replica set.
- Added deployment and recovery runbooks with environment isolation, index migration, backups and restore rehearsal, monitoring, rollback, and a release checklist.
- Type checking, lint, both production builds, 29 Vitest cases, and 6 production-build Playwright cases passed. The compiled API returned liveness `200` and readiness `503` before index preparation. The preparation job succeeded twice and the restarted API returned readiness `200` on the disposable replica set. The logs are under `.test-artifacts/phase23-*.log`.
- The Compose CLI validated the configuration. Actionlint, nginx syntax checking with a disposable TLS certificate, Prometheus configuration and rules checks, and Blackbox Exporter configuration checking passed. Docker image builds, the container smoke job, and GitHub-hosted CI execution remain unverified on this workstation. A Docker daemon is unavailable.
- Next milestone is release acceptance in an authorized environment. Run the container job on a Docker-enabled runner, then verify staging ingress, restore recovery, and any configured live providers before requesting production approval.

### Atlas development connectivity

- After adding the approved single-address network entry, the read-only application probe authenticated and pinged `digitalworld_seller_dev`. A local backend startup confirmed connectivity and readiness `503`. Read-only metadata showed zero collections. The next Atlas task is approved preparation of the Seller Central collections and indexes, followed by a readiness recheck.
- Approved preparation completed for `digitalworld_seller_dev`. Read-only metadata showed 35 collections and the required identity and rating indexes. A fresh local backend process reported Atlas connected and returned `200` for liveness and readiness. The process was stopped after verification. Next verification is an approved staging check of configured external integrations.

### Local development preview

- Started the frontend and backend on loopback ports 3000 and 5000 after checking listener ownership. Chromium rendered the login screen with zero page exceptions. The frontend proxy reported Atlas connected and readiness `200`. A signed-out dashboard request redirected to login.
- SMTP is absent in development, so live registration email and password recovery are still unavailable. KYC, storefront and Razorpay credentials are also absent. The next live signup task is configuring an approved SMTP sender and verifying email delivery.
- Strict type checking, including CSS side-effect imports, lint, and both production builds passed. The first Vitest run passed 28 cases and the inventory case timed out while the build was running. The inventory case passed by itself in 10.91 seconds at the original timeout. All six Playwright cases passed on the fresh production build with a disposable replica set. Local services remained listening on 3000 and 5000. Evidence is under `.test-artifacts/local-check-*.log` and `.test-artifacts/local-preview-smoke.log`.

### Google sign-in redirect recovery

- The callback now exchanges either Firebase's redirect credential or its restored current user for a Seller Central session. It verifies `/auth/session` before navigating to the dashboard, and shows an actionable error if the session cookie was not accepted. New Google registrations now persist the entered business name.
- Type checking and lint passed; `npm test` passed all 29 tests across 8 files; `npm run build` passed for the backend and frontend. The real Google browser redirect still needs a user retest in the configured Firebase browser environment.
- Next: retry Google sign-in locally and report any message shown on the login page if session verification fails.

### Google sign-in popup

- Google sign-in now starts from a button click and exchanges the popup result for a verified Seller Central session. Blocked and closed windows show messages on the login page.
- Chrome reached Google's account page and showed the expected message after the popup was closed. Local API readiness returned `200`. Type checking, lint, and both production builds passed.
- The initial Vitest run passed 27 of 29 cases. Two Orders cases timed out at 20 seconds. The focused Orders rerun passed all eight cases with a 60 second timeout.
- After the browser retry, live logs recorded a successful session exchange (`204`), followed by session verification and a `200` dashboard response. The user's visual confirmation is pending.

### Dashboard sidebar layout

- The desktop sidebar and mobile menu now scroll within the visible viewport. Lower navigation links stay inside the themed sidebar on short pages such as Products.
- Type checking, lint, both production builds, and all 29 Vitest cases passed. Chrome verified sidebar scrolling at widths of 320, 390, 768, 1024, and 1360 pixels. The focused Playwright merchant session case passed after correcting its navigation selector. It checks that the desktop Products sidebar scrolls to Settings without moving the page and covers the existing mobile navigation flow.
- Next: confirm the layout in the reported Brave browser session after refreshing Products.

### Notification connection and onboarding diagnostics

- Notification startup waits for short-lived mounts and the initial history request. A session `401` stops the socket and asks the merchant to sign in again. Transport retries are bounded, and the notification panel supports manual retry after a server disconnect.
- Typecheck, lint, both production builds, and all 29 Vitest tests passed. The focused Playwright merchant session case passed and covered the live connection and inventory notification on the isolated API and database.
- Next: obtain the approved Seller Terms URL and version before configuring and verifying local KYC onboarding. Backend readiness returned `200`, but onboarding requires its own private storage and policy settings.

### SMTP and catalog verification

- The configured SMTP transport passed its connection verification. The local backend watcher reloaded after the environment change. Backend readiness and the registration page returned `200`. Delivery to a real registration inbox still needs verification.
- Typecheck, lint, all 29 Vitest tests, and all six Playwright tests against the production build passed. The disposable lifecycle test verified registration, login, merchant approval, product publication, public seller store display, and the authenticated DigitalWorld catalog feed.
- Next: verify a live registration with a designated inbox, configure approved onboarding terms and private storage, and confirm that the main DigitalWorld storefront consumes the catalog feed. Live onboarding and storefront integration settings are missing.

- Live email registration subsequently returned `202`, and the account owner confirmed email verification. Password login returned `204`, and the session and dashboard returned `200`. Merchant status is `onboarding`. Approved terms, private storage configuration, merchant review, and the live storefront connection are still required before listing a real product.

- Started an isolated manual preview on ports 3100 and 5100 with a disposable local replica set. Verified the preview terms response, registration, email verification through a local sink, both browser logins, the seller onboarding form, and the administrator review page. Next manual check is to submit and approve a test application and create a product draft.

- With approval, prepared only the onboarding collection in `digitalworld_seller_dev` after checking the configured and connected database names. Verified `merchantonboardings` and its unique merchant and status review indexes. The customer database was outside the operation. Next: configure the local onboarding terms and a stable private encryption key, then restart the backend and verify the signed-in onboarding route.

- Configured a private onboarding key and local terms version `local-test-v1` on the development backend. The test terms route is restricted to loopback development on `digitalworld_seller_dev`. Verified readiness and the terms page at `200`, then signed in through Chrome and verified an authenticated onboarding response of `200` and the rendered form. Typecheck, lint, both production builds, and all 30 automated tests passed.
- Next: submit a development application with disposable details, review it through a separate administrator account, and verify that the merchant can create a product draft after approval.

