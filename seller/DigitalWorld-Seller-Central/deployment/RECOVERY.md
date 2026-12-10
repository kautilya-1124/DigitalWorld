# Backup, restore and rollback

## Backup policy

Use the authorized Atlas backup capability for the target tier. Record the approved recovery point and recovery time objectives, snapshot or continuous backup cadence, retention, and restore permissions. Before a release with database changes, record a usable restore point at the chosen UTC timestamp. Record database and application release identifiers alongside it. Keep the KYC and order encryption keys needed by that restore point in the approved secret manager with independent recovery access. Restrict backups and recovery logs to operators with data access approval.

Run a restore rehearsal periodically and before material migrations. Restore to an isolated destination with restricted access and a temporary database identity. Keep outbound account mail, payment events, storefront access and reservation expiry processing disabled during rehearsal. Validate connectivity, indexes, a limited set of record counts, settlement totals by currency, inventory consistency, and authorized decryption using the keys for the restore point. Record the observed recovery time, data recovery point and checks. Dispose of the restore environment through the approved retention process. [Atlas backup and restore](https://www.mongodb.com/docs/atlas/backup-restore-cluster/)

## Application rollback

1. Record the incident, failed health or smoke check, release image IDs and start time. Drain incoming business writes at ingress if integrity or schema compatibility is uncertain. Pause provider intake and preserve pending events for reconciliation.
2. Check compatibility with the prior release. If its readers and writers support the current database state, set `SELLER_RELEASE` to the previous approved tag and use that release's Compose definition and the correct runtime environment file. Verify that the local image IDs match the recorded release before running `docker compose up -d --no-build --pull never --wait --wait-timeout 90`.
3. Check direct readiness and the ingress login path, then verify the affected business flow. Reopen writes and reconcile pending reservations, provider events and settlements once the operator confirms integrity. Reuse the original checkout references and provider event IDs for supported retries.
4. If the current data is incompatible, keep writes paused. Obtain approval for a forward repair or a restore to an isolated replacement database. Determine the authoritative cutover point and reconcile orders, stock, payments and refunds accepted after it. Validate the replacement database and prepare the matching release before switching the environment to it. Preserve the current database for investigation until the recovery owner approves its disposition.

## Incident evidence

Record the deployed and restored image IDs, timeline, backup timestamp, applied migrations, readiness results, affected integrations and reconciliation outcome in the incident record. Use aggregate counts and request IDs. Keep customer records, credentials and encrypted data outside the incident record.
