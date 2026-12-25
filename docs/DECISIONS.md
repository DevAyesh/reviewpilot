# Decisions and verification

- The offline demo uses fixture review data and the deterministic mock provider. Live credentials are not needed for tests.
- The remote was initially empty; a base commit on main is required before a pull request can be opened. The feature history never writes main.
- Production images omit fixtures. The Compose demo uses builder stages and mounted sample data.
- A dashboard disable is a hard kill switch. YAML on the default branch takes priority for all other settings. Values in a PR branch cannot change the bot's own behavior on that PR.
- Budget checks use the larger of the o200k_base and cl100k_base counts plus chat overhead and the maximum response size. Actual provider usage is recorded when available. Unknown live price rates are zero until configured. Very long or incomplete files are skipped rather than attaching comments to uncertain lines.
- The queue is durable only while Redis persistence and its deployment are healthy. Retention is seven days for event and finished job deduplication. The explicit PostgreSQL delivery retention is also seven days. A stalled posting call is reconciled with a marker; remote exactly-once posting cannot be guaranteed during concurrent manual replays or process loss. The demo adapter is in-memory for posted GitHub data only; PostgreSQL still stores review runs.
- A signed OAuth session is an access snapshot for at most 30 minutes. An installation removal immediately deactivates affected repo access. Individual collaborator permission changes take effect after reauth; do not extend session TTL without revalidating access.
- GitHub does not expose review-thread resolution or reactions as a reliable webhook for this implementation; documented ignore replies are the only supported feedback trigger. No learning is implemented.
- CI and production images run Node 22. The mock suite does not exercise live GitHub or paid provider calls.
