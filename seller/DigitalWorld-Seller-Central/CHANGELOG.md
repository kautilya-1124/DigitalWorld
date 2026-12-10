# Changelog

## Unreleased

- Added storefront entry URLs, marketplace catalog pagination, conditional checkout status, and verified product ratings.
- Created persistent workspace documentation and recorded the audited starting point.
- Added workspace lint and regression checks, validated environment configuration, structured request logs, and separate liveness and readiness endpoints.
- Added merchant registration, verification, password recovery, protected routes, membership authorization, and account activity. Live Atlas and email status is tracked in BLOCKERS.md.
- Added versioned commission policies, idempotent earnings posting, full-refund reversals, and merchant settlement statements.
- Added merchant return review and receipt, admin allocation of verified provider refunds, and settlement adjustments that account for previous allocations.
- Added merchant performance reports with daily activity, currency totals, and CSV export.
- Added order conversations, a merchant inbox with unread status, and storefront message retrieval.
- Added scheduled merchant promotions, capped coupon redemptions, and discount totals tied to committed checkouts.
- Fixed the production WebSocket rewrite used by merchant notifications.
- Added the merchant assistant for stock, sales, payments, settlement, and workflow questions, plus a provider boundary for AI listing drafts.
- Added merchant price comparison with verified product matching, condition-specific history, price references, and a shared provider search budget.
- Expanded the administrator review workspace with merchant status controls, return oversight, disputes, commission versions, platform settings, audit, security activity, and health.
- Hardened CORS, upload validation, authentication throttling, response headers, query limits, and shutdown. Added optional indexes for real dashboard and admin queries.
- Added a connected commerce regression, frontend unit tests, and keyboard and accessibility checks. Fixed pricing identity lookup to use the catalog's saved specification fields.

