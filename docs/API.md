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

The webhook returns 401 for an invalid signature, 400 for malformed signed input, 202 for an accepted or correctly ignored event and 503 if enqueueing fails. A 202 acknowledges receipt. Review processing happens asynchronously.

Dashboard JSON is never cached. The browser uses the signed `rp_session` cookie, valid for 30 minutes. Logout clears the current browser cookie. For settings updates, send the exact configured web origin and JSON containing only the fields to change. An unauthorized repository returns 404. Changes record the repository ID, actor ID, timestamp and field names in the same transaction.

## Metrics and limits

Send `Authorization: Bearer <METRICS_TOKEN>` to `GET /metrics`. The token is mandatory in production. If configured in any environment, missing or incorrect credentials return 401. Keep the endpoint private. Review counts and duration totals cover retained reviews.

| Routes                                 | Limit per 60 seconds | Identity                               |
| -------------------------------------- | -------------------: | -------------------------------------- |
| `/webhooks/*`                          |                  600 | Client IP                              |
| `/auth/*`                              |                   30 | Client IP                              |
| `/api/*`, `/public-config`, `/metrics` |           240 shared | Signed-in user ID, otherwise client IP |

Redis shares counters across API processes. The `RateLimit` header reports remaining requests and reset seconds. A 429 includes `Retry-After`. When the limiter cannot reach Redis, protected routes return 503 with a five-second retry hint. Health and readiness probes bypass the limiter. Readiness still checks Redis. See [proxy configuration](SETUP.md#proxy-configuration) before enabling forwarded addresses.
