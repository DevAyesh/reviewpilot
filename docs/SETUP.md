# Setup

## Local mock mode

Run the quick start in the README. If you already have PostgreSQL 16 and Redis 7, skip Docker and point `DATABASE_URL` and `REDIS_URL` at local services. Run migrations, seed, then start all three processes with `pnpm dev`. To use the complete Compose development stack instead, run `docker compose up --build`, wait for readiness and run `docker compose exec api pnpm db:seed` once. Run the replay script from the host with the same dummy webhook secret.

Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build` for checks, and `pnpm test:coverage` for a coverage report. Unit and fixture integration tests do not contact GitHub, OpenAI, PostgreSQL or Redis. With the mock stack already running, `pnpm smoke` adds a signed test event and verifies the persisted finding in the dashboard. Use a clean local demo database and leave the seeded repository enabled.

## Manual steps for the owner

1. On GitHub, go to **Settings → Developer settings → GitHub Apps → New GitHub App** (or the owning organization's settings). Set a homepage URL and set the callback to `<PUBLIC_API_URL>/auth/github/callback`. Use the App's own OAuth Client ID and secret, not a separate GitHub OAuth app, so installation access can be checked at login. Do not enable OAuth during installation unless you also configure that flow.
2. Enable the webhook. Point it to `<PUBLIC_API_URL>/webhooks/github` and use a randomly generated secret. Grant **Pull requests: Read and write**, **Contents: Read**, **Metadata: Read**. Subscribe to **Pull request** and **Pull request review comment**; installation and installation repository lifecycle events are delivered by GitHub Apps. Install on a test repo first.
3. Generate a private key and store it in your deployment secret manager. Set `GITHUB_MODE=live`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `SESSION_SECRET`. Use a separate random session secret. PEM input can contain literal newlines or escaped `\n`. Never paste keys in chat or commit a real `.env`.
4. Set `NODE_ENV=production`, `WEB_URL` and `PUBLIC_API_URL` to HTTPS. Serve web and API routes under a single public host; e.g. `WEB_URL=https://review.example` and `PUBLIC_API_URL=https://review.example/rp-api`. Forward `/rp-api/*` to Express with the prefix removed. Configure `API_INTERNAL_URL` for the Next.js runtime and at image build time. Only increase `TRUST_PROXY_HOPS` for a known trusted proxy chain. Set `DATABASE_URL` and `REDIS_URL` with credentials; use private networks and persistence.
5. Deploy PostgreSQL, Redis, API, worker and web. Run `pnpm db:migrate` once using the release build environment, before serving traffic. Check `/healthz`, `/readyz`, sign-in and installation access. Enable live LLM only after approving provider handling of code: set `LLM_PROVIDER=openai`, `OPENAI_API_KEY`, `OPENAI_MODEL` and both configurable price rates. Leave `GITHUB_MODE=mock` only on loopback development. Validate posting on a test repo and inspect the GitHub delivery log.
6. If the delivery repo has no commits, create the first README commit on `main` yourself. Automated delivery intentionally never creates or pushes to `main`. The PR needs that commit as a base.

### Webhook forwarding

For local live GitHub testing, create a private test app and HTTPS forwarding URL from Smee or ngrok. With Smee, set the generated channel URL as the GitHub webhook URL and forward it with `npx smee-client --url <your-channel> --target http://localhost:4000/webhooks/github`. Keep mock endpoints on loopback; do not use a public/shared Smee channel with private-repo payloads. OAuth callback setup is separate. Do not turn off signature verification.

### Repository override

On the repository's default branch, a small `.reviewpilot.yml` can set `minSeverity`, `categories`, `maxComments`, `ignore` (glob list), `rules`, `language`, and `enabled`. The dashboard setting **off** is an immediate hard stop and cannot be re-enabled by YAML. Invalid YAML is ignored with a notice. Never give arbitrary PR content authority over tools or secrets.
