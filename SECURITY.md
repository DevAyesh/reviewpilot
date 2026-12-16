# Security policy

ReviewPilot is a Phase 1 project. Security fixes target the current maintained default branch. Audit notes and safeguards are in [Security review](docs/SECURITY_REVIEW.md).

## Reporting a security issue

If available, use [GitHub private vulnerability reporting](https://github.com/DevAyesh/reviewpilot/security/advisories/new). Otherwise contact the repository owner privately and ask for a secure reporting channel. Do not put credentials, private repository content, or actionable security details in a public issue or pull request.

Describe the affected version, component, and practical impact. Use synthetic examples and redact tokens, installation keys, and customer data. Do not test against installations you do not control.

## If a credential was exposed

Revoke or rotate it first, restrict access to affected systems, and check the provider's audit log. A commit deleting a secret does not erase it from Git history, and a passing scan is not proof that no secret was exposed.
