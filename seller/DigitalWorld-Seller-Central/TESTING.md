# Testing

Run `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build` from the root. Vitest runs backend and frontend checks. The first database test run downloads a MongoDB binary under `.test-artifacts`. Test code passes its own loopback replica-set URI.

The Playwright suite exercises the real production frontend and a local API fixture. Build with `SELLER_API_ORIGIN=http://127.0.0.1:5000` and run `npm run test:e2e` with ports 3100 and 5000 free. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a compatible installed Chromium executable, or install the Playwright browser into a workspace-local `PLAYWRIGHT_BROWSERS_PATH`. Use a workspace-local temporary directory for browser and test artifacts.

To run the same checks while a preview uses port 5000, set `SELLER_E2E_API_PORT=5100` and `SELLER_NEXT_BUILD_DIR=.next-e2e` for the browser run. Use the same Next.js build directory and `SELLER_API_ORIGIN=http://127.0.0.1:5100` for its production build. Check listener ownership on ports 3100 and 5100 before running Playwright.

## Coverage

| Area | Automated checks |
| --- | --- |
| Unit tests | Settlement arithmetic and input validation, upload validation, exact currency rendering, frontend request errors and cancellation |
| API and database integration | Account verification and recovery, scoped KYC and catalog access, admin controls, merchant socket authorization, concurrent stock reservation, idempotent checkout, signed webhook intake, settlement posting, refund allocation, reporting, promotions, order messages, assistant, and pricing |
| Browser commerce lifecycle | Registration and KYC approval, publication with actual catalog specifications, inventory receipt and reservation, replay-safe paid checkout, manual delivery, settlement, partial refund, and report reconciliation |
| Storefront contract | Merchant entry links, marketplace cursor, split-order status and conditional reads, payment, tracking and refund projection, variant availability, and concurrent verified rating replay |
| UI, responsive, and accessibility regression | Registration form keyboard navigation and validation, automated axe scan of that page at mobile and desktop widths, merchant and admin navigation, tabular reports, and responsive pricing |

The full lifecycle case is tagged `@reconciliation`. Run it with `npm run test:e2e -- --grep @reconciliation` after building the matching frontend. It signs provider events inside the local test, provisions its administrator within the disposable fixture, and uses separate authenticated browser contexts for the two merchant identities. Live Atlas, SMTP, Razorpay, courier, KYC providers, storefront, AI, and pricing integrations need their own authorized verification. The automated accessibility scan covers the tested registration states.

