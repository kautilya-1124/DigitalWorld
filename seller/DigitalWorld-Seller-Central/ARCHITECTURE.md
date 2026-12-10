# Architecture

Next.js renders the merchant dashboard. Express owns API validation, authorization, and persistence. Mongoose connects to the database specified by the backend configuration.

The authentication design uses server-side opaque sessions and membership-scoped authorization. The production browser API should use the same origin as the frontend.

Onboarding stores application data and private evidence as AES-256-GCM ciphertext. The application binds ciphertext to a merchant and data field. The configuration includes the applicable terms URL and version. Merchant owners save drafts and submit them, and a platform administrator reviews submitted applications. Approval updates merchant eligibility in the same transaction as the review decision.

