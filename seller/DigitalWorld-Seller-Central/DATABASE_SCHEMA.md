# Database schema

The expected development database is `digitalworld_seller_dev`. Collection and index creation is an explicit operator action. The app checks identity prerequisites without creating them.

| Model | Purpose and invariants |
|---|---|
| SellerUser | Normalized, unique email, Argon2id password hash, platform role, verification state, one-time token digests and expiry, credential version |
| Merchant | Workspace display name and onboarding, approval, or suspension status |
| MerchantMembership | Unique account and merchant pair with owner, manager, or staff role |
| SellerSession | Unique SHA-256 token digest, expiry index, user index, credential version, remember and rotation state |
| AuthActivity | Account activity with a cursor index and 180-day expiry. Events contain request IDs and internal user IDs |
| MerchantOnboarding | Unique merchant application with revision, review state, encrypted field snapshot and document map, terms acceptance, and status history |
| SellerStore, StaffInvitation | One store per merchant, unique public store slug, revision-checked updates, scoped staff invitations with digested tokens and expiry |
| SellerProduct, SellerProductImage | Unique SKU per merchant, categorized listing, moderation state and revision, scoped private image bytes that become public only with the listing |
| ProductVariant, SellerWarehouse | Per-merchant variant SKUs and warehouse codes. Variants reference the parent product and its optional image |
| InventoryBalance, InventoryAdjustment, InventoryReservation | Unique merchant, variant, and warehouse balance. Adjustment keys and reservation references are unique per merchant |
| CheckoutPayment, PaymentWebhook, ProviderRefund | Unique provider order and captured payment references, signed-event receipts deduplicated by identifier and body digest, and append-only refund records |
| SettlementPolicy, SettlementEntry | Immutable policy versions and application-level append-only ledger entries. An order can have one earnings entry and one full-refund reversal. Entries retain currency, policy version, and amounts in minor units |
| SellerOrderReturn, RefundAllocation | One return case per seller order. Append-only refund allocations with unique provider refund and seller order pairs. Allocations retain the incremental commission credit for posted earnings |
| OrderConversation, OrderMessage | Order-scoped encrypted messages with a unique sequence and sender-side idempotency key. The conversation holds the latest buyer sequence and the shared merchant read cursor |
| Promotion | Merchant-scoped campaign, optional unique coupon within the merchant and marketplace, activation window, usage cap, and exact redemption totals. Campaign counters and the order's promotion and line-discount snapshots commit in the same transaction |
| PriceObservation, PriceSearchControl | Merchant and variant observations scoped to a verified product identity and condition. TTL indexes expire observations and search controls. Durable search controls coordinate concurrent refreshes and count attempts against the provider account budget |
| AdminSetting, SellerDispute | Revision-checked registration and category controls. One dispute per seller order with a revision-checked review and resolution lifecycle |
| AuthThrottle | Shared authentication attempt counters keyed by HMAC, with an expiring window and TTL index |
| ProductReview | Rating 1–5 for a delivered purchase. A unique seller order and product pair makes retries safe. The merchant and product index supports published rating summaries. |

Performance reports use merchant and creation date indexes on seller orders, settlement entries, and refund allocations, plus the checkout capture-date index. Prepare these indexes with the existing database preparation job on an authorized database.

Registration, password reset, session mutations, and their corresponding activity events use transactions and require a replica set. Runtime probes and integration results are tracked in PROGRESS.md.

