# Seller Central development

- Work inside this workspace. Keep the customer-facing applications independent.
- Preserve existing environment files and exclude credentials and personal data from logs, tests, and documentation.
- Check listener ownership before starting services. Development uses ports 3000 and 5000.
- Authorize access on the server and scope merchant-owned records to verified membership.
- Use disposable test data and database infrastructure. External changes, deployment, pushes, and paid resources require explicit approval.
- Run type checking, lint, tests, and production builds for each milestone. Record actual results and the next task in PROGRESS.md.
- Keep unavailable integrations explicit. Metrics and business records must come from authoritative data.

