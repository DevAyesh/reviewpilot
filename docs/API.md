# API

| Method | Path                    | Purpose                                                              |
| ------ | ----------------------- | -------------------------------------------------------------------- |
| GET    | /healthz                | Process health                                                       |
| GET    | /readyz                 | PostgreSQL and Redis readiness                                       |
| GET    | /metrics                | Aggregate review totals and latency in text format                   |
| POST   | /webhooks/github        | Raw JSON; needs GitHub event, delivery and SHA-256 signature headers |
| GET    | /public-config          | Landing-page mode and install link                                   |
| GET    | /auth/github            | Begin GitHub App OAuth                                               |
| GET    | /auth/github/callback   | Verify state, exchange code and create session                       |
| GET    | /auth/demo              | Local mock mode only                                                 |
| POST   | /auth/logout            | Clear session; same-origin form                                      |
| GET    | /api/me                 | Current session identity                                             |
| GET    | /api/repos              | Authorized repositories                                              |
| GET    | /api/repos/:id          | Settings and recent reviews                                          |
| PATCH  | /api/repos/:id/settings | Same-origin JSON settings patch, for managers                        |
| GET    | /api/reviews/:id        | Review and findings                                                  |
| GET    | /api/stats              | Counts, cost and feedback for authorized repos                       |

Ingress replies 401 for an invalid signature, 400 for bad signed input, 202 for supported accepted or correctly ignored events, and 503 if enqueueing is unavailable. 202 is acknowledgement, not completed analysis. Dashboard JSON is never cached. Owner task: restrict metrics at the reverse proxy in production.
