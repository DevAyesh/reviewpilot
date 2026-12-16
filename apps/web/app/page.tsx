import { buttonVariants } from "./ui/button";
import { get } from "./data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const config = await get<{
    mode: "mock" | "live";
    installUrl: string | null;
  }>("/public-config", true).catch(() => null);
  return (
    <div className="hero">
      <section className="hero-copy">
        <p className="meta">Pull request review</p>
        <h1>Review the lines that changed</h1>
        <p className="hero-desc">
          ReviewPilot checks your GitHub pull requests and points to actionable
          issues on the exact lines involved.
        </p>
        <div className="action-row">
          {config?.mode === "mock" ? (
            <a href="/rp-api/auth/demo" className={buttonVariants()}>
              Open local demo
            </a>
          ) : (
            <a href="/rp-api/auth/github" className={buttonVariants()}>
              Log in with GitHub
            </a>
          )}
          {config?.installUrl && (
            <a
              href={config.installUrl}
              className={buttonVariants({ variant: "outline" })}
            >
              Install GitHub App
            </a>
          )}
        </div>
        {config?.mode === "mock" && (
          <p className="muted">
            <small>Sample data. No GitHub account or API key needed.</small>
          </p>
        )}
      </section>
      <figure
        className="panel diff-window"
        aria-label="Example pull request finding"
      >
        <figcaption className="diff-caption">
          <strong>Invoice total formatting</strong>
          <span className="meta">Example · PR #12</span>
        </figcaption>
        <p className="meta panel-body">src/invoice.ts</p>
        <div className="diff-preview" aria-label="Example unified diff">
          <div className="diff-row">
            <span className="line-no">07</span>
            <span aria-hidden="true"> </span>
            <code>function total(cents) {"{"}</code>
          </div>
          <div className="diff-row" data-side="remove">
            <span className="line-no">08</span>
            <span aria-label="Removed">−</span>
            <code> return cents / 100;</code>
          </div>
          <div className="diff-row" data-side="add">
            <span className="line-no">08</span>
            <span aria-label="Added">+</span>
            <code> return cents;</code>
          </div>
          <div className="diff-row">
            <span className="line-no">09</span>
            <span aria-hidden="true"> </span>
            <code>{"}"}</code>
          </div>
        </div>
        <div className="hero-finding">
          <div className="inline-meta">
            <span className="chip" data-severity="medium">
              Medium
            </span>
            <span className="meta">Bug · line 8</span>
          </div>
          <h2>Preserve dollar conversion</h2>
          <p className="muted">
            Returning cents makes the displayed total 100 times too large.
          </p>
        </div>
      </figure>
    </div>
  );
}
