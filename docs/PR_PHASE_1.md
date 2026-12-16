# Phase 1 MVP

## Checklist

- [x] M1: pnpm workspaces, shared tooling, Docker recipes, CI
- [x] M2: PostgreSQL schema, migration, seed, API health and readiness
- [x] M3: signed webhook ingress, delivery deduplication and queue
- [x] M4: diff filtering, chunking, limits and line mapping
- [x] M5: mock and OpenAI providers, structured findings, review posting
- [x] M6: repository settings and validated YAML overrides
- [x] M7: GitHub login, access checks and dashboard
- [x] M8: ignore-reply feedback, overview metrics and status UI
- [x] M9: test fixtures, documentation and release handoff

**Mocked:** GitHub data/posting and LLM inference during verification. The end-to-end demo uses actual PostgreSQL, Redis, signed HTTP delivery and rendered dashboard output.

**Not verified:** live GitHub App installation, OAuth, real GitHub comment submission, OpenAI inference and Docker builds; no real credentials were requested. Review-thread resolution and reactions are not captured; ignore replies are supported.

**Owner steps:** Create the GitHub App, configure a public HTTPS callback and webhook, install it on a test repo, set the environment, run database migrations, and deploy all services. See [SETUP.md](SETUP.md). Do not merge automatically.
