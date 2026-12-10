# Milestone plan

1. Stabilize workspace tooling, environment validation, health endpoints, diagnostics, and local verification.
2. Implement merchant identity, email verification and recovery, sessions, merchant membership, and route protection.
3. Add onboarding and KYC review, then store management and staff permissions.
4. Build catalog, inventory, real-time updates, orders, and fulfillment in dependency order.
5. Add payments, settlement, returns, reporting, communications, and promotions.
6. Prepare approved AI and pricing integrations, administration, security and performance review, integration contracts, and production packaging.

### Settlement implementation

1. Persist versioned commission policies with explicit merchant, category, and marketplace scope.
2. Capture each line's category and commission policy version before calculating earnings. Send older orders with missing policy inputs to reconciliation.
3. Append ledger entries once per verified financial event. Keep each currency separate and record refunds through compensating entries.
4. Expose scoped statements and reconciliation status. Enable outbound payouts only with approved provider configuration and reconciliation checks.

