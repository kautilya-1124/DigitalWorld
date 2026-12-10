# Security

Express validates requests and enforces merchant membership before accessing merchant records. Store only digests of opaque session tokens and one-time credentials. Keep credential and personal data out of logs. Authentication, cross-tenant access, and recovery flows require automated regression coverage.

Passwords use Argon2id and a minimum of 15 characters. Sessions expire after 12 hours or 30 days with remember-me. Production uses an HttpOnly, Secure, SameSite=Lax, host-scoped cookie. Login issues a fresh token. Active dashboard sessions can rotate their token after 15 minutes, and password reset revokes prior sessions. Browser writes require an exact frontend Origin and JSON content. SMTP uses TLS and secrets remain backend-only.

Authentication throttles by client address and, for login, by normalized address digest. For multiple API instances, use `AUTH_THROTTLE_STORE=mongo` with the same operator-managed `AUTH_THROTTLE_KEY` on each instance. Prepare the `AuthThrottle` collection and TTL index first. Mongo stores HMAC identifiers and expiring counters. Protected auth writes return `503` while the selected store is unavailable. The memory mode remains the default for existing configurations. General API and payment-webhook request limits use separate per-process buckets.

Onboarding stores sensitive fields and PDF, PNG, or JPEG evidence as authenticated ciphertext. Upload validation caps files at 512 KiB, bounds image structure and dimensions to 4096 by 4096, and requires canonical Base64. KYC documents are downloaded as opaque attachments. Admin reads and downloads require an administrator session and are recorded in activity. Production still requires approved malware scanning, retention, and key management.

The assistant authorizes the merchant owner or manager on every request. Stock, financial answers, and workflow questions stay inside Seller Central. The listing adapter contract limits inputs to the catalog fields documented in INTEGRATION.md, which require approval for external use. Treat the catalog text as untrusted, validate the output against listing rules, and review drafts in the merchant workflow before publication.

Price comparison authorizes the merchant owner or manager and resolves the variant within that merchant's catalog. The provider request uses product identifiers, variant attributes, currency, and requested condition. Seller Central validates the result and stores only matched offer fields within the approved retention window. Retailer URLs are shown as links for merchants to open.

Platform administration checks the administrator role on each request. Suspension uses the existing merchant access and public visibility checks. Status changes, settings, disputes, KYC and catalog decisions, and commission versions append audit events in the same transaction as the change. Audit events use internal IDs and structured decisions in the existing 180-day activity collection. Security monitoring reports denied logins with request IDs and timestamps.

## Phase 20 defensive review

| Area | Controls and verification |
| --- | --- |
| Access control and tenancy | Authenticated server queries use verified membership, scoped record identifiers, or an explicit administrator role. Regression tests cover cross-merchant denial, suspended merchants, public visibility, and protected admin operations. |
| Session and request safety | Host-scoped production cookies, opaque session digests, token rotation, and revocation remain in use. Browser writes enforce the exact configured Origin and JSON. Credentialed CORS uses an exact origin allowlist. The API caps bodies and rejects compressed JSON. |
| Input and output | Zod and explicit field selection bound request input. Catalog regexes escape merchant input. React renders text values and retailer links use HTTPS. Frontend responses prevent framing, block object loads, restrict form targets, and omit referrers. Uploaded media uses direct seller asset URLs. |
| Integration and socket boundaries | Socket.IO checks the frontend origin and authenticates membership before room access, then rechecks it on delivery. Razorpay uses signed raw bytes and the configured account identifier. Transactional regression coverage checks duplicate financial events, coupon limits, refunds, and inventory reservation races. |
| Logging and cache | Request logs contain request identifiers, method, status, and duration. Private API responses and errors are marked `no-store`. The dashboard recovery boundary offers retry without rendering exception details. |
| Availability and query work | Catalog reads have execution budgets. The Mongo connection pool has a queue timeout. Optional index preparation adds targeted membership, security activity, directory, return, and currency-price indexes. Shutdown lowers readiness before draining connections and waiting for active stock expiry work. |

Production proxy verification still needs the approved ingress topology. The proxy must replace untrusted forwarded headers and block direct or shorter paths when using a trusted-hop setting. Review general rate limits at the ingress when running multiple API instances. The dependency audit uses the platform trust store with TLS verification enabled. Next.js 15 is in maintenance LTS through January 31, 2027. [Next.js support policy](https://nextjs.org/support-policy)

