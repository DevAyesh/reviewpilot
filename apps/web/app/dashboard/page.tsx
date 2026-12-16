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
  const scale = scaleLinear({
    domain: [0, Math.max(1, ...counts.map((item) => item.count))],
    range: [0, 100],
    clamp: true,
  });
  if (!counts.length) return <p className="muted">No findings yet.</p>;
  return (
    <ul className="bars">
      {[...counts]
        .sort(
          (a, b) => b.count - a.count || a.category.localeCompare(b.category),
        )
        .map(({ category, count }) => (
          <li key={category}>
            <div className="bar-label">
              <span>{category}</span>
              <span className="mono">{count}</span>
            </div>
            <div aria-hidden="true" className="bar-track">
              <div className="bar-fill" style={{ width: scale(count) + "%" }} />
            </div>
          </li>
        ))}
    </ul>
  );
}

export default async function Dashboard() {
  const [me, repos, stats] = await Promise.all([
    get<{ login: string; mock: boolean }>("/api/me"),
    get<Repo[]>("/api/repos"),
    get<Stats>("/api/stats"),
  ]);
  const accounts = [...new Set(repos.map((repo) => repo.account))];
  return (
    <div className="stack">
      <header className="page-intro">
        <div className="small-stack">
          <p className="meta">
            Workspace / {me.login}
            {me.mock ? " · Sample data" : ""}
          </p>
          <h1>Review overview</h1>
        </div>
        <form method="post" action="/rp-api/auth/logout">
          <button className="text-button">Sign out</button>
        </form>
      </header>
      <dl className="metrics">
        <div className="metric">
          <dt>Reviews in 7 days</dt>
          <dd>{stats.reviews}</dd>
        </div>
        <div className="metric">
          <dt>Estimated cost</dt>
          <dd>{money(stats.cost)}</dd>
        </div>
        <div className="metric">
          <dt>Installations</dt>
          <dd>{accounts.length}</dd>
        </div>
      </dl>
      <div className="desk-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>Repositories</h2>
            <p className="muted">
              <small>
                Open a repository to see recent reviews and settings.
              </small>
            </p>
          </div>
          <div className="panel-body">
            {repos.length === 0 ? (
              <p className="muted">
                Install the GitHub App on a repository to see it here.
              </p>
            ) : (
              accounts.map((account) => (
                <div key={account} className="account">
                  <h3>{account}</h3>
                  <ul className="rows">
                    {repos
                      .filter((repo) => repo.account === account)
                      .map((repo) => (
                        <li className="repo-row" key={repo.id}>
                          <Link
                            className="quiet-link"
                            href={"/repos/" + encodeURIComponent(repo.id)}
                          >
                            {repo.name}
                          </Link>
                          <Toggle
                            id={repo.id}
                            enabled={repo.enabled}
                            editable={repo.canManage}
                            label={repo.name}
                          />
                        </li>
                      ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Findings by category</h2>
          </div>
          <div className="panel-body">
            <Bars counts={stats.categories} />
            {!!stats.ignored.length && (
              <div className="feedback-chart">
                <h3>Marked ignore</h3>
                <Bars counts={stats.ignored} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
