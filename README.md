# ReviewPilot

ReviewPilot reviews changed lines on GitHub pull requests and posts one review with a short summary and inline findings. A Next.js dashboard shows review history, estimated cost, feedback, and per-repository settings.

## Run a credential-free demo

Requires Node.js 20.19+, pnpm 10 (via Corepack), PostgreSQL, and Redis. Docker Compose is the easiest way to run the databases.

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
docker compose up -d postgres redis
pnpm db:migrate
pnpm db:seed
pnpm dev
```

In another terminal, run `pnpm replay-webhook fixtures/pull_request.json`. Open [localhost:3000](http://localhost:3000), choose **Open local demo** and select `demo/reviewpilot-example`. PR #12 should have one finding. No GitHub request or LLM inference is made. To test a second run, change the fixture's PR number. For an automated local check, run `pnpm smoke`.

```mermaid
flowchart LR
  GitHub -->|signed event| API[Express API]
  API --> Redis[(BullMQ / Redis)]
  Redis --> Worker[Review worker]
  Worker -->|diff and COMMENT review| GitHub
  Worker --> LLM[Mock or OpenAI]
  Worker --> DB[(PostgreSQL / Prisma)]
  DB --> API
  API --> UI[Next.js dashboard]
```

## Includes

- Signed webhooks, queued work, deduplication, retry and dead-letter tracking.
- Bounded, line-aware diff review, structured findings and optional suggestions.
- GitHub App setup, repository settings, OAuth, and a responsive dashboard.
- Offline fixture mode, migrations, CI, and container recipes.

**Stack:** TypeScript, pnpm, Express, BullMQ, Redis, Next.js, Tailwind, shadcn-style components, and Prisma/PostgreSQL.

**Screenshots:** the local demo has an overview, repository settings and review detail page; capture screenshots after running a fixture.

See [setup](docs/SETUP.md), [architecture](docs/ARCHITECTURE.md), [API](docs/API.md) and [decisions and verification](docs/DECISIONS.md).
