import { buttonVariants } from "./ui/button";
import { get } from "./data";
export const dynamic = "force-dynamic";
export default async function Home() {
  const config = await get<{
    mode: "mock" | "live";
    installUrl: string | null;
  }>("/public-config", true).catch(() => null);
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[1.4fr_1fr]">
      <section className="max-w-2xl py-10">
        <p className="caption mb-4">Pull request review</p>
        <h1 className="text-5xl font-bold leading-[1.06] tracking-tight sm:text-6xl">
          Find the issues worth fixing.
        </h1>
        <p className="muted my-6 max-w-xl text-lg">
          ReviewPilot checks changed lines in GitHub pull requests. See
          actionable findings, what was skipped, and review costs in one place.
        </p>
        <div className="flex flex-wrap gap-3">
          {config?.mode === "mock" ? (
            <a href="/rp-api/auth/demo" className={buttonVariants()}>
              Open local demo
            </a>
          ) : (
            <a href="/rp-api/auth/github" className={buttonVariants()}>
              Log in with GitHub
            </a>
          )}
          {config?.installUrl ? (
            <a
              href={config.installUrl}
              className={buttonVariants({ variant: "outline" })}
            >
              Install GitHub App
            </a>
          ) : null}
        </div>
        {config?.mode === "mock" ? (
          <p className="muted mt-4 text-sm">
            Demo mode. No GitHub account or API key needed.
          </p>
        ) : null}
      </section>
      <aside className="panel">
        <p className="caption mb-3">What a review includes</p>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className="pill">Medium · Bug</span>
          <span className="muted text-sm">src/invoice.ts:8</span>
        </div>
        <h2 className="mb-2 text-lg font-bold">Preserve dollar conversion</h2>
        <p className="muted mb-3">
          Returning cents makes the displayed total 100 times too large.
        </p>
        <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-sm text-indigo-200">
          return cents / 100;
        </pre>
      </aside>
    </div>
  );
}
