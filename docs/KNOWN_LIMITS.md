# Known limits

- Redis counters use 60-second windows. Webhooks allow 600 requests per IP, authentication 30 per IP and dashboard routes 240 per signed-in user or anonymous IP. Redis failures return 503 with a five-second retry hint. Health probes remain available.
- Next.js rewrites share the web server's socket IP and strip incoming client IP headers. For per-client IP limits, route the API directly through a trusted ingress that replaces incoming forwarding headers. Set `TRUST_PROXY_HOPS` to the exact chain length and `TRUSTED_PROXY_IPS` to the comma-separated proxy addresses. Leave both at their defaults for direct access and never allowlist an unsanitized proxy.

- ReviewPilot does not collect GitHub reaction or thread-resolution feedback. It records supported human `ignore` replies to known ReviewPilot comments.
- It posts COMMENT reviews only. It does not approve, request changes, apply code automatically, or merge PRs.
- ReviewPilot merges findings with the same file, diff side, category, and normalized three-line context. A change to the category or the code on the anchor line can cause a repeat comment.
- GitHub may omit or truncate patches. Binary, generated, oversize, and out-of-scope files are deliberately skipped; see the review summary.
- Model output is fallible. Prompt and data separation, schema validation, line anchoring, and deduplication reduce risk, not eliminate it. The synthetic evaluation is a regression check, not proof of real-world accuracy.
- Token and cost figures are estimates or provider-reported usage when available. Redis durability, rate limits, and asynchronous GitHub responses still affect delivery and recovery.
- Drain old workers before applying the review checkpoint migration. It copies existing review totals into the call ledger once. Earlier unrecorded calls cannot be recovered.
- A crash after a call is reserved but before its result is saved can require another paid call. Unconfirmed reservations count against the review and the installation budget for the UTC month the call started. Dashboard totals show settled usage only.
- A live review can continue for up to 32 additional processing windows when it saves new work. Timeouts without progress use the normal five-attempt retry policy. Dry runs do not save checkpoints or usage.
- Real OAuth, installation credentials, provider access, and production permissions must be verified with an approved test repository. Start read-only with `REVIEW_DRY_RUN=true`.
- Session cookies expire 30 minutes after login. GitHub permission revocations can take up to 30 minutes to take effect. Signing in refreshes the user's grant snapshot. Logout clears this browser's cookie but does not revoke another copy. Repository and installation deactivation still apply on each request.
- This phase retains Node 20 for compatibility. Validate a supported Node LTS and dependency updates before deploying.
