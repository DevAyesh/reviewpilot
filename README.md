# ReviewPilot

[![CI on main](https://github.com/DevAyesh/reviewpilot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DevAyesh/reviewpilot/actions/workflows/ci.yml)
[![TypeScript in strict mode](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Credential-free mock demo](https://img.shields.io/badge/demo-no%20API%20keys-555555)](#quick-start)

ReviewPilot is a GitHub App that reviews the changed lines in a pull request and posts a summary with inline findings. Its dashboard shows what was reviewed, what was skipped, and the estimated cost. Try the local flow with a sample PR before connecting GitHub or a model provider.

![ReviewPilot’s dark dashboard in mock mode, showing review counts, repositories, and findings](docs/images/reviewpilot-dashboard-dark.webp)

## What it does

- **Review changed lines.** Honor repository settings, ignore globs, file limits, and token budgets. Post comments, never approvals or change requests.
- **Keep the webhook fast.** Verify GitHub signatures, queue reviews in Redis, and record results and findings in PostgreSQL.
- **Give repositories separate controls.** Set severity, categories, comment limits, and language in the dashboard. Use `.reviewpilot.yml` for checked-in settings.
- **Track results and feedback.** See review history, usage, and estimates. ReviewPilot records a human reply beginning with `ignore` on one of its comments.

## Quick start

Use Node.js 22 LTS (22.12 or later on the 22.x line) and pnpm 10.32.1. Docker Compose can start PostgreSQL 16 and Redis 7. If you already run them locally, point `.env` at a dedicated demo database and Redis instance and skip Compose.

```sh
git clone https://github.com/DevAyesh/reviewpilot.git
cd reviewpilot
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d postgres redis
```

When both services are healthy in `docker compose ps`:

```sh
pnpm db:migrate
pnpm db:seed
pnpm dev
```

From a second terminal in the same checkout:

```sh
pnpm replay-webhook fixtures/pull_request.json
```

Open [http://localhost:3000](http://localhost:3000), choose **Open local demo**, and select `demo/reviewpilot-example`. **PR #12** should show one finding about returning cents instead of dollars. Replaying the same PR and head is deduplicated. Run `pnpm smoke` for an automated check against the running mock stack.

## How it works

```mermaid
flowchart LR
  GitHub["GitHub pull request"] -->|"Signed event"| API["Express API"]
  API --> Queue["Redis / BullMQ"]
  Queue --> Worker["Review worker"]
  Worker -->|"Fetch diff and post one review"| GitHub
  Worker --> Model["Mock provider or OpenAI"]
  Worker --> DB["PostgreSQL / Prisma"]
  DB --> API
  API --> Web["Next.js dashboard"]
```

| Directory         | Role                                                   |
| ----------------- | ------------------------------------------------------ |
| `apps/api`        | Signed webhook intake, GitHub sign-in, dashboard API   |
| `apps/worker`     | Review jobs, diff processing, findings, GitHub posting |
| `apps/web`        | Next.js dashboard                                      |
| `packages/shared` | Queue contracts, settings, and Prisma migrations       |

## Testing and contributing

```sh
pnpm audit --prod --audit-level=high
pnpm lint
pnpm typecheck
pnpm test
pnpm eval --provider mock
pnpm build
```

Tests use mock integrations instead of real GitHub or OpenAI credentials. See the [latest integrated QA results](https://github.com/DevAyesh/reviewpilot/issues/13) for the tested commit, passed checks, and outstanding work. The [earlier regression report](docs/QA.md) records the worker fixes. For a bug, open a [GitHub issue](https://github.com/DevAyesh/reviewpilot/issues) with your setup, expected behavior, and a minimal example without secrets or private code. Keep fixes on a feature branch and add a regression test.

## Before upgrading

Drain old workers before running migrations. The call ledger imports existing usage once. Follow the [release sequence](docs/SETUP.md#release-sequence) before starting new consumers. Production requires a separate `METRICS_TOKEN`. Automatic deletion of review history is off by default.

Reviews resume from validated checkpoints after a retry. Each model call has its own budget reservation. A timeout can leave a reservation in place if the provider may have processed the request. See [known limits](docs/KNOWN_LIMITS.md).

## Configure a real installation

Follow the [setup guide](docs/SETUP.md) to configure the GitHub App, OAuth, secrets, and deployment. Then use the [first live-test checklist](docs/LIVE_TEST.md) with a disposable repository and start in dry-run mode so nothing posts to GitHub.

```sh
pnpm run doctor
pnpm dev --dry-run
```

`pnpm run doctor` runs ReviewPilot’s checks. Without `run`, pnpm runs its own diagnostic. Start the pilot with `LLM_PROVIDER=mock`; enable a real provider only after approving [what review data it receives](docs/SETUP.md#data-sent-to-the-model-provider). Dry runs with a live provider still transmit code and may incur charges.

This is a Phase 1 MVP. Live GitHub and OpenAI calls are not covered by the mock demo. Billing, automatic fixes, and feedback-based learning are out of scope.

[Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Design decisions](docs/DECISIONS.md)

## License

ReviewPilot is licensed under the [Apache License 2.0](LICENSE).
