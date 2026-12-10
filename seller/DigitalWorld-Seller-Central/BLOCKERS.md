# Blockers

- External writes, deployment, pushes, paid resources, and customer-facing application changes require approval.
- Verified the development Atlas connection. After approved preparation, `digitalworld_seller_dev` reported 35 collections, the identity and rating indexes passed their checks, and backend liveness and readiness returned `200`.
- Applying collections and indexes to any other Atlas environment requires separate approval. The application does not apply them on startup.
- Live email delivery requires approved SMTP configuration and verification. The registration and recovery APIs report email unavailability when SMTP is absent.
- Production KYC collection requires approval for India-specific document and tax rules, private document retention, malware scanning, and encryption key management. Automatic courier integration, identity authority checks, and bank verification have no configured providers.
- Local merchant onboarding returns `ONBOARDING_UNAVAILABLE` until the backend has a private `KYC_ENCRYPTION_KEY`, an approved HTTPS `KYC_TERMS_URL`, and its `KYC_TERMS_VERSION`. Keep the encryption key in backend configuration and retain it for existing encrypted applications.
- Live Razorpay verification requires approved credentials and outbound provider configuration. Merchant settlements additionally require an approved commission policy, refund allocation rules, and a payout provider.
- Live AI listing generation requires an approved provider, credentials, and a data policy for the selected catalog fields. Image improvement requires an approved media provider. Customer-review summaries require an authorized review source.
- Live price comparison requires the existing upstream SerpAPI contract or another approved provider with structured product identity, condition, and offer evidence, plus approved credentials and retention terms.

