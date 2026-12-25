# Known limits

- ReviewPilot does not collect GitHub reaction or thread-resolution feedback. It records supported human `ignore` replies to known ReviewPilot comments.
- It posts COMMENT reviews only. It does not approve, request changes, apply code automatically, or merge PRs.
- ReviewPilot merges findings with the same file, diff side, category, and normalized three-line context. A change to the category or the code on the anchor line can cause a repeat comment.
- GitHub may omit or truncate patches. Binary, generated, oversize, and out-of-scope files are deliberately skipped; see the review summary.
- Model output is fallible. Prompt and data separation, schema validation, line anchoring, and deduplication reduce risk, not eliminate it. The synthetic evaluation is a regression check, not proof of real-world accuracy.
- Token and cost figures are estimates or provider-reported usage when available. Redis durability, rate limits, and asynchronous GitHub responses still affect delivery and recovery.
- Real OAuth, installation credentials, provider access, and production permissions must be verified with an approved test repository. Start read-only with `REVIEW_DRY_RUN=true`.
- Session repository grants are short-lived snapshots. Individual changes can take effect at the next sign-in unless the app or repository is uninstalled first.
- This phase retains Node 20 for compatibility. Validate a supported Node LTS and dependency updates before deploying.
