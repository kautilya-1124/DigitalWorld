# Decisions

- Preserve the Next.js, Express, TypeScript, and MongoDB workspace structure.
- Keep local ports 3000 and 5000 and preserve the existing health endpoint.
- Use opaque server-side sessions and explicit membership checks for merchant data.
- Use versioned terms and manual admin review for India-first merchant onboarding. Format checks are recorded separately from provider verification.
- Require merchant approval before creating a store. One store per merchant keeps initial ownership and public routing explicit.

