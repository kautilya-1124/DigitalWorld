# Integrations

Seller Central is independent of DigitalWorld, FashionWorld, and OpenWear. Cross-application integration will use versioned authenticated APIs and validated events. Provider features require explicit configuration and verification.

The frontend uses the same-origin `/seller-api` path. `SELLER_API_ORIGIN` selects the upstream Express service. Configure it consistently at build and runtime. The development backend listens on 127.0.0.1:5000. SMTP is optional configuration. Tests inject a mail sink into an isolated Express app and do not send account email.

Razorpay intake requires `RAZORPAY_ACCOUNT_ID`, `RAZORPAY_WEBHOOK_SECRET`, and prepared payment indexes. Point an approved provider at `/api/v1/webhooks/razorpay` and preserve raw request bytes through the proxy. The storefront must supply the linked provider order ID. Partial refunds are retained for reconciliation because a checkout can span merchants. This phase records provider events and makes no outgoing financial calls.

Prepare settlement indexes with the existing database preparation job on an authorized database before upgrading a running payment integration. An administrator must publish an approved policy version and supply reconciled deductions before posting an earnings entry. Orders without historical category snapshots require review. A full refund reverses gross and commission. It preserves previously recorded fees and shipping deductions until separate evidence confirms a credit.

Prepare return and refund allocation indexes before enabling payment webhooks on this version. Admins allocate refunds recorded by signed provider webhooks. Commission credits round proportionally against cumulative refunded gross per seller order. A verified full checkout refund reverses the remaining gross and commission, accounting for earlier allocations. The workflow does not issue provider refunds or restock inventory.

Order messaging uses the same server-side storefront token and order encryption key as the order integration. Prepare the conversation and message indexes on an authorized database. Call the integration route only from a trusted storefront backend after validating the signed-in customer's checkout ownership. Merchant replies are persisted for the storefront to retrieve. Customer-facing rendering and delivery are separate storefront work.

Promotions require prepared campaign indexes on the authorized database. The trusted storefront backend requests a quote before showing the final price, uses the quoted amount when creating the provider order, and submits the same quote with the checkout reference before collecting payment. If the quote changes, the storefront must obtain a fresh quote and confirm the new price with the buyer. Order submission reserves inventory and records the campaign redemption in the same transaction. Keep the integration token and raw quote requests on the storefront server. Customer-facing checkout integration and live Razorpay verification remain pending.

Merchant Assistant answers supported questions locally using inventory balances, the performance report, and seller workflow guidance. The listing-draft adapter accepts only the selected listing's name, brand, marketplace, and category, plus that marketplace's valid category options. Provider selection, credentials, and approval of the proposed data fields are required before wiring a live adapter. Image improvement and customer-review summaries require their respective provider and data source.

Price comparison accepts an approved backend adapter through the app's `pricingProvider` dependency. The adapter must return its observation time and independently verified GTIN, brand, model, saved variant attributes, currency, condition, retailer, public HTTPS offer URL, and price in minor units. The [SerpApi Google Shopping API examples](https://serpapi.com/google-shopping-api#api-examples) show titles, seller names, and price fields. Exact matching requires structured evidence for each offer beyond those fields. The existing upstream SerpAPI integration contract, credentials, and retention terms remain pending.

Configure the adapter with its approved cache and retention windows and a Seller Central search budget for the provider account. The budget is shared across API instances and measured in UTC calendar months. Upstream attempts, including failed requests, count against the local budget. Cached reads reuse fresh observations. History and price-change notifications are produced by merchant-triggered refreshes. Prepare the price comparison indexes on an authorized database before enabling a live adapter.

Platform administration uses the existing operator-granted administrator role. Apply the settings and dispute collections through the existing database preparation command on an authorized database. The Review workspace displays operational readiness and counts from the authenticated API.

The database preparation job also installs the shared auth throttle and optional query indexes. Existing application readiness does not depend on the optional query indexes. See SECURITY.md for the shared throttle configuration and trusted proxy behavior.

## DigitalWorld handoff

Seller Central Google sign-in uses the Firebase project ID configured in `backend/.env` and the browser keys in `frontend/.env.local`. Enable Google as a Firebase Authentication provider and authorize the storefront's local development domains in Firebase. The backend verifies Firebase ID token signatures and project audience before creating its own HttpOnly Seller Central session. It does not trust client-supplied email or verification status. Google sign-in does not depend on SMTP. Link only provider-verified emails to existing Seller Central accounts. The first Google sign-in creates an onboarding merchant and owner membership.

1. Keep Customer Login in DigitalWorld. Use `GET /api/v1/integrations/entry-points` for Merchant Login and Start Selling. Navigate to the returned Seller Central URLs without forwarding credentials or session tokens.
2. Configure the integration credential on the trusted storefront backend. Use HTTPS, keep both applications' database access separate, and prepare the rating indexes on an authorized Seller Central database.
3. Read the versioned catalog feed and resolve store profiles, images, variants, current availability, and OpenWear metadata through the documented APIs. Treat catalog and variant prices as display data and use the server-side quote for checkout.
4. Store each checkout reference alongside the buyer who owns it. Verify ownership on the storefront server before reading status, accessing messages, or submitting product ratings. Keep the integration credential on that server.
5. On a buyer's order screen or a rate-limited background job, use `If-None-Match` to detect changes. Derive customer notifications from actual changes and deduplicate them in the storefront. A durable outbound event feed and notification delivery remain pending.

See `API_CONTRACTS.md` for response fields, cursor rules, and rating behavior. The existing merchant return and provider refund reconciliation workflows supply the customer status read. Storefront return submission, OpenWear rendering, and live DigitalWorld and FashionWorld verification remain pending.

