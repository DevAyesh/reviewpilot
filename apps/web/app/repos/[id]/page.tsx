import Link from "next/link";
import { get, money, stamp } from "../../data";
import { SettingsForm, type Values } from "../../ui/settings";
type Review = {
  id: string;
  pr: number;
  title: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  tokensIn: number;
  tokensOut: number;
  estimatedCost: string;
  _count: { findings: number };
};
export default async function Repository({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await get<{
    name: string;
    settings: Values;
    canManage: boolean;
    reviews: Review[];
  }>("/api/repos/" + encodeURIComponent(id));
  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard" className="quiet-link text-sm">
          ← Dashboard
        </Link>
        <h1 className="title mt-3 break-all">{data.name}</h1>
      </div>
      <section className="panel">
        <h2 className="mb-2 text-xl font-bold">Recent reviews</h2>
        {data.reviews.length === 0 ? (
          <p className="muted">
            No reviews yet. Open a non-draft pull request, or replay a local
            fixture.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="muted">
                  {[
                    "Pull request",
                    "Status",
                    "Findings",
                    "Tokens",
                    "Cost",
                    "Duration",
                  ].map((s) => (
                    <th className="py-3 pr-3" key={s}>
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.reviews.map((r) => (
                  <tr
                    className="border-t border-slate-200 dark:border-slate-800"
                    key={r.id}
                  >
                    <td className="py-3 pr-3">
                      <Link className="quiet-link" href={"/reviews/" + r.id}>
                        #{r.pr} {r.title}
                      </Link>
                      <p className="muted text-xs">{stamp(r.startedAt)}</p>
                    </td>
                    <td>
                      <span className="pill">{r.status}</span>
                    </td>
                    <td>{r._count.findings}</td>
                    <td>{r.tokensIn + r.tokensOut}</td>
                    <td>{money(r.estimatedCost)}</td>
                    <td>
                      {r.finishedAt
                        ? (
                            (new Date(r.finishedAt).getTime() -
                              new Date(r.startedAt).getTime()) /
                            1000
                          ).toFixed(1) + "s"
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel">
        <h2 className="mb-2 text-xl font-bold">Review settings</h2>
        <p className="muted mb-5 text-sm">
          <code>.reviewpilot.yml</code> on the default branch can override these
          values.
        </p>
        <SettingsForm
          id={id}
          initial={data.settings}
          editable={data.canManage}
        />
      </section>
    </div>
  );
}
