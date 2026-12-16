# ReviewPilot

[![CI on main](https://github.com/DevAyesh/reviewpilot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DevAyesh/reviewpilot/actions/workflows/ci.yml)
[![TypeScript in strict mode](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Credential-free mock demo](https://img.shields.io/badge/demo-no%20API%20keys-256047)](#quick-start)

ReviewPilot is a GitHub App that reviews the changed lines in a pull request and posts a summary with inline findings. Its dashboard shows what was reviewed, what was skipped, and the estimated cost. Try the local flow with a sample PR before connecting GitHub or a model provider.

![ReviewPilot dashboard in mock mode, showing one reviewed pull request and one bug finding](docs/images/reviewpilot-dashboard.png)

## What it does

- **Review changed lines.** Honor repository settings, ignore globs, file limits, and token budgets. Post comments, never approvals or change requests.
- **Keep the webhook fast.** Verify GitHub signatures, queue reviews in Redis, and record results and findings in PostgreSQL.
- **Give repositories separate controls.** Set severity, categories, comment limits, and language in the dashboard. Use `.reviewpilot.yml` for checked-in settings.
- **Track results and feedback.** See review history, usage, and estimates. ReviewPilot records a human reply beginning with `ignore` on one of its comments.

## Quick start

You’ll need Node.js 20.19+ (Node 20), pnpm 10, PostgreSQL, and Redis. Docker Compose below starts the database and queue. If you already run PostgreSQL and Redis separately, point `.env` at them and skip Compose. Node 20 is retained for Phase 1 compatibility; validate a supported LTS before deploying.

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
pnpm lint
pnpm typecheck
pnpm test
pnpm eval --provider mock
pnpm build
```

Tests use mock integrations instead of real GitHub or OpenAI credentials. See the [QA report](docs/QA.md) for regression evidence and remaining manual checks. For a bug, open a [GitHub issue](https://github.com/DevAyesh/reviewpilot/issues) with your setup, expected behavior, and a minimal example without secrets or private code. Keep fixes on a feature branch and add a regression test.

## Configure a real installation

Use the [setup guide](docs/SETUP.md) for GitHub App permissions, OAuth, secrets, migrations, and HTTPS deployment. Start with a test repository and keep `LLM_PROVIDER=mock` while verifying sign-in and review posting. Enable a real model provider only after approving how it handles your review input.

This is a Phase 1 MVP. Live GitHub and OpenAI calls are not covered by the mock demo. Billing, automatic fixes, and feedback-based learning are out of scope.

[Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Design decisions](docs/DECISIONS.md)

## License

ReviewPilot is licensed under the [Apache License 2.0](LICENSE).
