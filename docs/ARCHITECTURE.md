# Architecture

The Express ingress verifies an HMAC over raw JSON, validates a minimal event, deduplicates in BullMQ by GitHub delivery ID, then returns 202. An 800 ms enqueue deadline returns 503 if Redis cannot accept the event. The event consumer persists installation/repo state and delivery IDs in PostgreSQL, then adds a review job keyed by repository, PR and head SHA. Installs are reconciled via lifecycle events and on user OAuth login.

A separate worker uses GitHub App installation credentials. It checks whether the PR is still reviewable, sorts changed files by risk, maps the two sides of each unified diff hunk, and reviews bounded chunks. JSON from the model is validated and repaired once when invalid. Findings are restricted to changed lines, sorted by severity and confidence, and deduplicated across chunks and previous completed runs. Review costs and token usage are persisted alongside staged findings before an outbound COMMENT review. The review and finding markers allow reconciliation if posting succeeds but saving the result fails.

Workers retry with exponential backoff; rate-limit headers extend the wait. A Redis lease keeps a single installation's reviews from spending budget concurrently. A hard cap on the next model call and a per-installation monthly token cap protect normal runs. The live worker checks GitHub's head before analysis and again before posting to avoid stale reviews. Failed jobs leave metadata in a dead-letter queue; logs carry job and request IDs, not full diffs or tokens.

Next.js proxies requests to REST; browser sessions are signed, HTTP-only, and expire after 30 minutes. The API filters data by installation-granted repository access and checks the request origin for mutations. The live OAuth token is used to build an access snapshot and is not retained. Webhooks stop access to uninstalled repositories. Only repository admins/maintainers or owners may edit live settings.

Feedback collects authenticated non-bot replies beginning with “ignore” to a known ReviewPilot inline comment. It is grouped by category and does not train or tune the reviewer.
