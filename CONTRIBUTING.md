# Contributing to ReviewPilot

Use a feature or fix branch based on the intended PR base. Keep the change focused and include a test that fails before the fix and passes afterward. Do not merge or push directly to `main` as part of developing a change.

## Develop and check

1. Follow the [mock quick start](README.md#quick-start). Use a disposable PostgreSQL database and Redis instance.
2. Install with `pnpm install --frozen-lockfile`.
3. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`. Run `pnpm smoke` against the local services for cross-service changes.
4. Run `pnpm eval --provider mock` for prompt, parser, or scoring changes. Add expected findings using only synthetic, safe examples. Do not bring real diff content into the evaluation fixtures.
5. Open one PR, include the evidence and remaining limits, and leave unrelated changes out. Write readable commit messages that explain the purpose of the change.

Do not commit `.env`, private keys, real payloads, model transcripts, or credentials. The GitHub workflow scans history with Gitleaks. Use the [security reporting process](SECURITY.md) for sensitive defects.
