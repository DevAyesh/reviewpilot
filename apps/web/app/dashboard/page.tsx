import Link from "next/link";
import { scaleLinear } from "@visx/scale";
import { get, money } from "../data";
import { Toggle } from "../ui/settings";
type Count = { category: string; count: number };
type Stats = {
  reviews: number;
  cost: string;
  categories: Count[];
  ignored: Count[];
};
type Repo = {
  id: string;
  name: string;
  account: string;
  enabled: boolean;
  canManage: boolean;
};
function Bars({ counts }: { counts: Count[] }) {
  const pct = scaleLinear({
    domain: [0, Math.max(1, ...counts.map((x) => x.count))],
    range: [0, 100],
    clamp: true,
  });
  return counts.length ? (
    <ul className="space-y-3">
      {counts.map((x) => (
        <li key={x.category}>
          <div className="mb-1 flex justify-between text-sm">
            <span>{x.category}</span>
            <span>{x.count}</span>
          </div>
          <div
            aria-hidden
            className="h-2 rounded-full bg-slate-100 dark:bg-slate-800"
          >
            <div
              className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
              style={{ width: pct(x.count) + "%" }}
            />
          </div>
        </li>
      ))}
    </ul>
  ) : (
    <p className="muted text-sm">No findings yet.</p>
  );
}
export default async function Dashboard() {
  const [me, repos, stats] = await Promise.all([
    get<{ login: string; mock: boolean }>("/api/me"),
    get<Repo[]>("/api/repos"),
    get<Stats>("/api/stats"),
  ]);
  const accounts = [...new Set(repos.map((r) => r.account))];
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="caption mb-2">Workspace · {me.login}</p>
          <h1 className="title">Review overview</h1>
        </div>
        <form method="post" action="/rp-api/auth/logout">
          <button className="quiet-link text-sm">Sign out</button>
        </form>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ["Reviews · last 7 days", String(stats.reviews)],
          ["Estimated total cost", money(stats.cost)],
          ["Connected installations", String(accounts.length)],
        ].map(([name, value]) => (
          <section className="panel" key={name}>
            <h2 className="muted text-sm font-semibold">{name}</h2>
            <p className="mt-2 text-3xl font-bold">{value}</p>
          </section>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <section className="panel">
          <h2 className="mb-4 text-xl font-bold">Repositories</h2>
          {repos.length === 0 ? (
            <p className="muted">
              Install the GitHub App on a repository to see it here.
            </p>
          ) : (
            accounts.map((account) => (
              <div key={account} className="mb-5 last:mb-0">
                <h3 className="caption mb-2">{account}</h3>
                <ul>
                  {repos
                    .filter((r) => r.account === account)
                    .map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 py-3 last:border-none dark:border-slate-800"
                      >
                        <Link
                          className="quiet-link break-all text-sm"
                          href={"/repos/" + r.id}
                        >
                          {r.name}
                        </Link>
                        <Toggle
                          id={r.id}
                          enabled={r.enabled}
                          editable={r.canManage}
                        />
                      </li>
                    ))}
                </ul>
              </div>
            ))
          )}
        </section>
        <section className="panel">
          <h2 className="mb-4 text-xl font-bold">Findings by category</h2>
          <Bars counts={stats.categories} />
          {stats.ignored.length ? (
            <>
              <h3 className="mb-3 mt-6 text-sm font-bold">Marked ignore</h3>
              <Bars counts={stats.ignored} />
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
