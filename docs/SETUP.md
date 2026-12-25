# Setup

## Local mock mode

Use Node.js 22 LTS (22.12+) and pnpm 10.32.1. Run the [quick start](../README.md#quick-start). If you already have PostgreSQL 16 and Redis 7, skip Docker and point `DATABASE_URL` and `REDIS_URL` at local services. Run migrations, seed, then start all three processes with `pnpm dev`. To use the complete Compose development stack instead, run `docker compose up --build`, wait for readiness and run `docker compose exec api pnpm db:seed` once. Run the replay script from the host with the same dummy webhook secret.

Run `pnpm lint && pnpm typecheck && pnpm test && pnpm eval --provider mock && pnpm build` for checks, and `pnpm test:coverage` for a coverage report. Unit and fixture integration tests do not contact GitHub, OpenAI, PostgreSQL or Redis. With the mock stack already running, `pnpm smoke` adds a signed test event and verifies the persisted finding in the dashboard. Use a clean local demo database and leave the seeded repository enabled.

## Manual steps for the owner

1. On GitHub, go to **Settings → Developer settings → GitHub Apps → New GitHub App** (or the owning organization's settings). Set a homepage URL and set the callback to `<PUBLIC_API_URL>/auth/github/callback`. Use the App's own OAuth Client ID and secret, not a separate GitHub OAuth app, so installation access can be checked at login. Do not enable OAuth during installation unless you also configure that flow.
2. Enable the webhook. Point it to `<PUBLIC_API_URL>/webhooks/github` and use a randomly generated secret. Grant **Pull requests: Read and write**, **Contents: Read**, **Metadata: Read**. Subscribe to **Pull request** and **Pull request review comment**; installation and installation repository lifecycle events are delivered by GitHub Apps. Install on a test repo first.
3. Generate a private key and store it in your deployment secret manager. Set `GITHUB_MODE=live`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `SESSION_SECRET`. Use a separate random session secret. PEM input can contain literal newlines or escaped `\n`. Never paste keys in chat or commit a real `.env`.
4. Set `NODE_ENV=production`, `WEB_URL=https://review.example` and `PUBLIC_API_URL=https://review.example/rp-api` using your own host. Set a random `METRICS_TOKEN` on the API and worker, which share a configuration schema. Use 32–256 URL-safe characters, distinct from the other credentials. Configure your scraper to use the [metrics bearer header](API.md#metrics-and-limits).
5. Set private `DATABASE_URL` and `REDIS_URL` endpoints with credentials and persistence. Start with `LLM_PROVIDER=mock`. To enable OpenAI, set `LLM_PROVIDER=openai`, `OPENAI_API_KEY`, `OPENAI_MODEL` and both per-million USD rates. Review the data flow below first.

## Proxy configuration

Serve the web app and API under the same HTTPS origin. Set `API_INTERNAL_URL` to the private Express origin at web build time and runtime. The Docker web build defaults to `http://api:4000`. The Next.js rewrite strips incoming IP headers. Express sees the web server's socket address, so unauthenticated requests through that rewrite share a limit.

For distinct client IPs, have the ingress route `/rp-api/*` directly to Express after removing the prefix. Restrict network access to the API. The outer proxy must discard any incoming `X-Forwarded-For` and set it from its socket peer. Subsequent trusted proxies append their peer. For one sanitizing proxy at `10.0.0.5`, use `TRUST_PROXY_HOPS=1` and `TRUSTED_PROXY_IPS=10.0.0.5`. For multiple proxies, list every proxy IP separated by commas and set the exact hop count. Otherwise keep zero hops and an empty list. Never allowlist an untrusted or pass-through proxy.

## Release sequence

1. Pause ingress and drain old workers, including delayed jobs. Stop old API and worker instances before migration. Back up PostgreSQL and Redis. Avoid mixing BullMQ 5 and 6 consumers.
2. In a clean release checkout run `pnpm install --frozen-lockfile`, `pnpm audit --prod --audit-level=high` and the checks above. Build the API, worker and web images using the corresponding `docker/*.Dockerfile` files with the repository root as context. Use the builder targets and fixture mounts for Compose development. Production runners omit fixtures.
3. Run `pnpm db:migrate` once from the release checkout or API builder with the target database configured. The checkpoint migration copies historical usage into the ledger. The next migration adds settings audit history and an index for retention. Never seed a live database.
4. Start the new API, worker and web services. Use the same `REVIEW_DRY_RUN=true` on API and worker for the first test. Verify health, readiness, protected metrics, OAuth, repository permissions and a signed delivery on a test repository. Resume ingress. Switch both services to posting mode together after verifying the dry run. Use a fresh PR head for the posting test.
5. If rollback is necessary, pause ingress and drain workers again. Reconcile the queue and usage records before restoring a compatible snapshot. Old workers cannot maintain the new call ledger.

## Data sent to the model provider

The local mock runs without provider requests. With OpenAI enabled, the worker sends system instructions, file path and language, a bounded diff chunk with context and line numbers, the PR title (up to 256 characters), description (up to 1,250), selected categories, review rules and requested language. An invalid review response may trigger one repair call with the same input. The summary receives the title, up to 12 finding titles and severities, skipped count and a digest of reviewed files. Changed lines come first, with up to 400 UTF-8 bytes per file and 2,048 bytes overall. Tight budgets can shorten the input further.

The worker masks recognized database URLs, bearer tokens, JWTs, provider keys and PEM private keys. It tracks PEM blocks before splitting patches into chunks. Pattern matching cannot guarantee removal of all secrets or proprietary information. Exclude sensitive paths and approve the provider's handling of code before enabling it. Live-provider dry runs still send requests and can incur costs. They do not post reviews or persist call accounting.

## Retention and audit

Both retention settings default to `0` (disabled). Non-dry-run workers check hourly. `REVIEW_RETENTION_DAYS` expires up to 500 finished reviews per pass, including their findings, checkpoints and calls. Reviews with calls in the current UTC month are protected until the month rolls over. `FAILED_CHECKPOINT_RETENTION_DAYS` separately removes up to 1,000 checkpoints per pass based on failure time, even when the parent review must remain. Deleting a checkpoint can make a retry repeat a paid call. Choose periods longer than your replay window. Deletion does not remove GitHub comments.

Settings changes create a separate `SettingsAudit` record with the signed-in GitHub user ID, repository ID, database timestamp and changed field names. Setting values are excluded. Review retention does not delete these audit records.

### Webhook forwarding

For local live GitHub testing, create a private test app and HTTPS forwarding URL from Smee or ngrok. With Smee, set the generated channel URL as the GitHub webhook URL and forward it with `npx smee-client --url <your-channel> --target http://localhost:4000/webhooks/github`. Keep mock endpoints on loopback; do not use a public/shared Smee channel with private-repo payloads. OAuth callback setup is separate. Do not turn off signature verification.

### Repository override

On the repository's default branch, a small `.reviewpilot.yml` can set `minSeverity`, `categories`, `maxComments`, `ignore` (glob list), `rules`, `language`, and `enabled`. The dashboard setting **off** is an immediate hard stop and cannot be re-enabled by YAML. Invalid YAML is ignored with a notice. Never give arbitrary PR content authority over tools or secrets.
