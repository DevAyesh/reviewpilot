# ReviewPilot test fixtures

- `github-webhooks/`: synthetic, trimmed examples based on the [GitHub App webhook payload reference](https://docs.github.com/en/webhooks/webhook-events-and-payloads). IDs, accounts, and repository names are fictional. The filenames match the event and action; tests set the delivery and signature headers separately.
- `live-diffs/`: hand-written examples of the hunk strings from the GitHub list-pull-request-files API. Binary file responses omit the `patch` field; this case is assembled in the test. The CRLF example is intentionally stored with CRLF bytes, and the missing-newline example includes Git's sentinel.
- The root-level `pull_request.json` and `changed-files.json` still power the existing replay/mock demo.
