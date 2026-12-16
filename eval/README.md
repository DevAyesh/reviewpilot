# ReviewPilot review quality evaluation

From the repository root:

```sh
pnpm eval
pnpm eval --provider openai
```

The default run uses a deterministic fixture oracle. It exercises the same diff
parser, chunk rendering, prompt input, structured output budget/validation, and
finding filters as the worker. It does **not** measure the production mock or
an AI model's ability to review code. The oracle looks for fixture-specific
patterns in rendered changed lines and does not have access to the expected
answers. CI fails if the oracle produces a false positive or misses an expected
finding.

The OpenAI run is explicit and requires `OPENAI_API_KEY` in the process
environment. `OPENAI_MODEL` is optional. It only sends the checked-in synthetic
fixtures; no GitHub access, repository credentials, or review posting is
involved. This mode may incur provider charges. An incomplete run exits nonzero;
otherwise model quality is reported without enforcing the mock threshold.

The report identifies the production review prompt version and gives
precision (correct / reported findings), recall (correct / expected
findings), false positives, and false negatives. The denominators count
only valid findings that pass the worker's confidence, category, severity,
and changed-line filters. Null denotes an undefined ratio. Exact duplicates
use the worker's fingerprints before scoring. Each expected issue may match
at most once, by exact file, side, line and category. Output includes only
synthetic fixture metadata and aggregate counts, not prompts, model-generated
text, or credentials.

These examples cover correctness, error handling, performance, security
controls, a missing assertion, and clean changes. Security fixtures describe
unsafe designs in inert comments; they contain no runnable vulnerability
demonstrations, attack inputs, secrets, or external targets. To add a case, use
one bounded single-file unified patch (start at its first `@@` hunk header),
enter the synthetic file name and expected changed-line anchors in
`cases.json`, then update the fixture oracle when necessary. A passing suite
is regression evidence, not a claim of general review quality or exploitability.
