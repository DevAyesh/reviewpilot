# ReviewPilot QA and regression report

Scope: the merged Phase 1 MVP, with GitHub and the model mocked. The Review Desk redesign and theme switch are separate in [PR #2](https://github.com/DevAyesh/reviewpilot/pull/2).

## Defects reproduced

| Defect                                                                         | Expected behavior                                                                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| A small per-review token limit claimed a monthly budget notice                 | Only the remaining monthly allowance triggers a monthly notice; the per-review cap still applies.                                    |
| An in-flight review could post after reviewing was disabled                    | Recheck repository eligibility and the dashboard switch immediately before posting.                                                  |
| An in-flight review could post after the pull request closed                   | Check current PR state before analysis and again before posting.                                                                     |
| A fully excluded diff still produced a model summary                           | Skip summary generation when no changed lines were reviewed and state the coverage limit.                                            |
| The mock summary described an invoice issue even when settings filtered it out | Build the mock summary from the findings that will actually be posted.                                                               |
| Two malformed model responses restarted the whole review                       | Try one repair, then skip the affected chunk without losing other work; count the calls. Transport failures still use queue retries. |
| Exactly 300 changed files produced a notice claiming there were more           | Add the fetch-limit notice only after an extra file is seen.                                                                         |

These cases have worker regression tests. The QA pass followed the reproduce–fix–retest approach from [Yor skills](https://github.com/dizzpy/yor-skill); no third-party skill was installed in the project.

## Checks and limits

- Local gates: `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.
- Mock smoke test: start PostgreSQL, Redis, the API, worker, and UI; replay a signed webhook; verify one persisted finding, delivery deduplication, session checks, rendered review, and ignore feedback.
- Still manual: verify real GitHub OAuth/App installation and comment posting on a test repo, validate model behavior and pricing with live credentials, and verify the production deployment separately. These tests do not prove the absence of other bugs.
