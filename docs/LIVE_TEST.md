# First live test

Use a private GitHub App and install it on **one throwaway repository**. Only use synthetic code without credentials or private data. Run the test before installing ReviewPilot anywhere else.

## 1. Configure GitHub and your services

- Follow [Setup: manual steps](SETUP.md#manual-steps-for-the-owner) to create the App, generate a private key, and configure OAuth. Grant **Pull requests: Read and write**, **Contents: Read**, and **Metadata: Read**. Subscribe to **Pull request** and **Pull request review comment**.
- Provide a private HTTPS webhook forwarding URL (see [Webhook forwarding](SETUP.md#webhook-forwarding)) or a staging deployment. Route the webhook to `POST /webhooks/github` on the API and use the exact same high-entropy `GITHUB_WEBHOOK_SECRET` on GitHub and in the runtime. Keep the OAuth callback separate; its URL ends in `/auth/github/callback`.
- Configure the API and worker with the same PostgreSQL, Redis, `GITHUB_MODE=live`, and `REVIEW_DRY_RUN=true`. Set the App ID, slug, PEM private key, OAuth client ID and secret, and a separate session secret as in `.env.example`. Keep live credentials in a local ignored `.env` for development or a deployment secret manager. **Do not seed the live database.**
- Start PostgreSQL and Redis, run `pnpm db:migrate`, then run `pnpm run doctor` from the repository root. Fix any **FAIL** rows first. The App installation check can pass before installation; it reports `No installations yet`. The webhook check only verifies local configuration. Use a delivery in the next step to check that the endpoint and signature actually work.
- Use `LLM_PROVIDER=mock` for the first pass to prove GitHub connectivity without sending code to a model. For a later inference test, approve the provider and set `LLM_PROVIDER=openai`, `OPENAI_API_KEY`, and `OPENAI_MODEL`. The doctor checks model metadata only; it does not make a completion request.

## 2. Dry-run an actual delivery

1. Start the API and worker. Locally, `pnpm dev --dry-run` is shorthand for setting `REVIEW_DRY_RUN=true` on both. In separately launched or Compose services, set the same value on both before starting or restarting them. Confirm the worker starts with `dryRun: true`.
2. Install the App on the test repo once the API is listening. In the App's **Advanced → Recent deliveries** section, confirm the `installation.created` (or `installation_repositories.added`) delivery returned HTTP 202. Run `pnpm run doctor` again and confirm it sees an installation. If the lifecycle delivery failed, redeliver it before opening a PR.
3. Open a non-draft PR from a human account. Use a small text-code change. To exercise a deterministic inline finding with the mock LLM, use the small invoice patch and line positioning from [changed-files.json](../fixtures/changed-files.json); otherwise a clean diff may have zero findings.
4. Confirm HTTP 202 for the PR delivery. In the worker output, look for `Dry-run review` with `status: completed`, PR number, finding count and severity breakdown, reviewed/skipped counts, and tokens. If `status: skipped`, the log shows a fixed reason (such as draft, disabled, superseded or budget depleted). HTTP 202 only confirms enqueue, not review completion.
5. Confirm there is **no** ReviewPilot review, comment, or budget notice on the PR. Dry runs deliberately don't store review rows or log rendered summaries, findings, filenames, code, or tokens/keys used for authentication. The dashboard is not a dry-run preview. Installation/repository state, webhook deliveries, and PR-head bookkeeping are still processed. If the live LLM is enabled, dry runs can send code to that provider and incur real charges; usage is capped per run but is **not** added to the persistent monthly totals. Use provider-side quotas for repeated dry runs.

## 3. Verify the first posted review

1. Leave the App installed only on the test repo. Stop the API and worker, then restart both with `REVIEW_DRY_RUN=false` and without `--dry-run`. These modes use separate Redis queues, so buffered dry-run jobs cannot post later.
2. Open a fresh non-draft PR or push a new commit to the current PR. Check for an HTTP 202 delivery and a worker `Job completed` event with `kind: reviews`.
3. On GitHub, expect one review by the App with a **ReviewPilot** summary and, if applicable, inline comments on changed lines. It must not approve or request changes. Redelivery of the same head should not create another review.
4. Sign into ReviewPilot with the GitHub account that can access the test repo. Open the repo's recent reviews and select the new PR run. Check `completed`, the PR link, findings, and token/cost fields. With an authorized database console, corroborate using the `Review` and `Finding` tables. For example (replace the PR number if needed):

   ```sql
   SELECT pr, status, "tokensIn", "tokensOut", "estimatedCost", "finishedAt"
   FROM "Review" WHERE pr = 12 ORDER BY "startedAt" DESC;
   ```

5. For failures, compare the delivery event/action and HTTP response with worker job logs. HTTP 401 usually means a missing/wrong signature or a forwarding proxy that changed the body; HTTP 503 means API queueing failed. For a 202 with no review, check draft/bot status, installation, repo settings, matched dry-run flags, and whether the job was skipped or retried. Do not paste raw delivery bodies, credentials, headers, or logs containing sensitive data into an issue.
