# ReviewPilot

A TypeScript GitHub pull request reviewer. API accepts signed events; a separate worker reviews bounded diff chunks; the web app shows results. Keep services separable and use injected dependencies in tests.

- apps/api: Express routes, webhooks, session and dashboard REST.
- apps/worker: GitHub adapter, queue consumer, review pipeline and LLM providers.
- apps/web: Next.js dashboard.
- packages/shared: validation, database, queue and core types.
- fixtures, scripts, docs, docker: replay, setup and delivery.

Run pnpm install, pnpm dev, pnpm lint, pnpm typecheck, pnpm test and pnpm build. Use strict TypeScript, Zod at trust boundaries, small focused modules, Prettier and conventional commits. Never include tokens, keys, real webhook secrets or .env in Git. Mock GitHub and LLM in tests and use the signed fixture replay for local demos. Never log complete diffs or secrets.

Work from main on feat/phase-1-mvp; never push or rewrite main. Use a conventional commit after each verified milestone and push the feature branch when the remote supports the workflow. Open/update a draft Phase 1 MVP PR after M1, mark ready only after final checks, never merge. Document decisions, mocked boundaries and blocked checks; do not mark failing milestones complete. Keep existing repository files and history.
