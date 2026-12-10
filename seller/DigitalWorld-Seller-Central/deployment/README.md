# Seller Central production deployment

This layout runs one Next.js frontend and one Express backend on a Linux Docker host with an existing TLS reverse proxy and a dedicated MongoDB Atlas replica set. The browser uses the Seller Central HTTPS origin. The proxy routes `/seller-api/` to Express, preserves the raw webhook body, and forwards the `/seller-socket` WebSocket upgrade. Next.js uses `http://backend:5000` for server-side calls and the built-in rewrite. The two host bindings are loopback-only on ports 3000 and 5000.

The documented topology uses Docker Engine with Compose 2.30 or newer, one trusted proxy hop, and a single backend replica. Merchant live events use process-local sockets. Keep one backend replica until shared event delivery and the proxy topology are tested. Use separate hosts for staging and production with this fixed port layout. Customer applications use the independently authorized integration described in `INTEGRATION.md`.

## Environment configuration

Use `deployment/.env.example` as the key inventory for each environment. Supply a dedicated backend environment file for staging and production through `SELLER_BACKEND_ENV_FILE`. Restrict access to the operator and Docker host. The Compose file reads values in raw format. Docker administrators can inspect the container environment, so limit host and Docker access to operators. The frontend receives only its internal API origin.

| Setting | Production configuration |
| --- | --- |
| `FRONTEND_ORIGIN` | Canonical HTTPS origin without a trailing slash, matching the ingress hostname and account email links. Staging uses its own hostname. |
| `MONGODB_URI`, `MONGODB_DB_NAME` | Dedicated replica set database and runtime identity for the environment. The runtime role needs application reads and writes plus index listing. Give collection and index preparation privileges to a separate temporary operator identity. |
| `TRUST_PROXY_HOPS` | `1` for the supplied nginx configuration. The proxy replaces inbound forwarding headers. Verify the actual path before using another topology. |
| `AUTH_THROTTLE_STORE`, `AUTH_THROTTLE_KEY` | `mongo` and a secret 32-byte hex key. The shared counter indexes must be present. |
| `SMTP_URL`, `SMTP_FROM` | Verified sender and configured mail transport for verification and account recovery. |
| `KYC_ENCRYPTION_KEY`, `KYC_TERMS_URL`, `KYC_TERMS_VERSION` | Stable 32-byte hex key and approved terms reference for onboarding. |
| `ORDERS_ENCRYPTION_KEY`, `STOREFRONT_INTEGRATION_TOKEN` | Stable 32-byte hex key and a separate URL-safe integration credential. Supply the integration credential to the authorized storefront backend only. |
| `RAZORPAY_ACCOUNT_ID`, `RAZORPAY_WEBHOOK_SECRET` | Account and signing secret for approved webhook intake. Verify the raw-body path at `/seller-api/v1/webhooks/razorpay` before accepting real events. |
| `INVENTORY_EXPIRY_WORKER` | `true` on the single API instance handling expired reservations. |

Maintain distinct databases, users, provider credentials and keys for development, staging and production. Preserve the encryption keys needed to read the data. Key rotation for existing ciphertext requires an approved data migration.

## Build and preflight

From the repository root, set `SELLER_RELEASE` to the approved immutable image tag and `SELLER_BACKEND_ENV_FILE` to the environment file path. Run these commands on an authorized host with a working Docker daemon. Check the ownership of listeners on 3000 and 5000 before starting containers. Save the resulting image IDs and build logs with the release record. Retain the previous approved images locally or in an authorized registry.

```sh
docker compose config --quiet
docker compose build
docker image inspect --format '{{.Id}}' "seller-central-backend:$SELLER_RELEASE" "seller-central-frontend:$SELLER_RELEASE"
```

Use `config --quiet` to avoid printing resolved backend environment values. Build the frontend with the same internal API origin used at runtime. Build context exclusions keep environment files, generated outputs and test artifacts out of the images.

## Prepare MongoDB before rollout

1. Record the current release, environment and restore point. Compare the target schema and indexes with the last released version. Rehearse the change against a disposable replica set before staging.
2. Point `SELLER_BACKEND_ENV_FILE` at the temporary migration environment file with the approved target database and operator identity. Use the same key configuration and terms settings as the runtime so conditional onboarding indexes are included. Run the compiled preparation job from the release image.

   ```sh
   docker compose run --rm --no-deps --pull never --entrypoint node backend dist/jobs/prepare-identity.js --apply
   ```

3. Confirm the job reports success for the intended database. If it stops partway, identify the failed operation and rerun after resolving it. The job creates collections and indexes and contains no data backfill. Review duplicate-key or conflicting-index failures with the database operator before retrying. Restore the runtime environment file path and revoke the temporary migration credential.
4. Plan future backfills separately with a dry run, bounded batches, checkpointing, mixed-version compatibility checks and reviewed reversal steps. Apply additive schema changes before the application release. Destructive cleanup requires its own release and approval after the rollback window closes.

## Start and verify

After approval, render the sanctioned hostname and certificate paths in `seller.nginx.conf.example`, run `nginx -t`, then enable the approved TLS vhost. Keep the loopback bindings and the single-hop forwarding contract. Verify the generated login links use the expected host.

```sh
docker compose up -d --no-build --pull never --wait --wait-timeout 90
curl --fail --silent --show-error http://127.0.0.1:5000/api/health/live
curl --fail --silent --show-error http://127.0.0.1:5000/api/health/ready
```

Compose health checks cover API process liveness and the frontend login route. `/api/health/ready` checks database connectivity and core index readiness independently. A `503` means the API should remain out of service. Check ratings, configured provider functions, and account mail independently before opening traffic. Exercise TLS login, same-origin authenticated requests, merchant WebSocket reconnect, catalog and checkout reads, and the signed webhook path in authorized staging. Production verification uses approved accounts and actions.

Plan a maintenance window for production changes that recreate containers in this single-host layout. The release workflow verifies the application and runs the Compose smoke checks on a disposable CI runner. [CI workflow](../.github/workflows/ci.yml)

## Monitoring

The samples in `monitoring/` configure Prometheus and Blackbox Exporter on the same host. Update the ingress target and connect the monitored environment to the operator's private alert routing. Bind the exporter and Prometheus to the management interface or loopback. Validate the config and rules with `promtool check config` and `promtool check rules` before enabling alerting. Probe liveness, readiness, and the TLS login path independently. Track repeated 5xx responses, latency, failed mail, webhook processing, MongoDB resource use, and backup failures using the API's structured logs and approved provider telemetry. Retain request IDs, status and timing. Keep headers, query strings, form data and provider payloads out of logs and alerts.

## Release checklist

- [ ] Type checks, lint, automated tests, production builds and container smoke tests pass for the release commit.
- [ ] Candidate and previous image IDs, database changes, restore point and on-call operator are recorded.
- [ ] Environment values, TLS validation, proxy headers, provider configuration and migrations are approved for the target.
- [ ] Direct liveness and readiness, login, merchant isolation, WebSocket upgrades, backups and monitoring are verified in staging.
- [ ] Any live provider or customer integration needed for the release has evidence and owner approval.
- [ ] Production approval is recorded. Observe readiness, 5xx rates and the approved smoke checks after rollout. Follow `RECOVERY.md` if the release fails.

Reference material. [Compose build specification](https://docs.docker.com/reference/compose-file/build/) · [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/) · [Prometheus multi-target exporters](https://prometheus.io/docs/guides/multi-target-exporter/)
