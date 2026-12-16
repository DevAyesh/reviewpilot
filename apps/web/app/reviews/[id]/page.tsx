import Link from "next/link";
import { get, money, stamp } from "../../data";
type Finding = {
  id: string;
  file: string;
  line: number;
  side: string;
  title: string;
  severity: string;
  category: string;
  message: string;
  feedback: string | null;
  suggestion: string | null;
};
type Review = {
  repoId: string;
  repo: { fullName: string };
  pr: number;
  title: string;
  status: string;
  summary: string | null;
  startedAt: string;
  estimatedCost: string;
  findings: Finding[];
};
const shade: Record<string, string> = {
  critical: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  high: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200",
  medium: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
};
export default async function ReviewDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const r = await get<Review>("/api/reviews/" + encodeURIComponent(id));
  const files = [...new Set(r.findings.map((f) => f.file))];
  return (
    <div className="space-y-6">
      <div>
        <Link href={"/repos/" + r.repoId} className="quiet-link text-sm">
          ← Repository
        </Link>
        <h1 className="title mt-3">
          #{r.pr} {r.title}
        </h1>
        <div className="muted mt-3 flex flex-wrap items-center gap-4 text-sm">
          <span className="pill">{r.status}</span>
          {stamp(r.startedAt)} · {money(r.estimatedCost)}
          <a
            className="quiet-link"
            href={"https://github.com/" + r.repo.fullName + "/pull/" + r.pr}
          >
            Open pull request
          </a>
        </div>
      </div>
      <section className="panel">
        <h2 className="mb-3 text-xl font-bold">Summary</h2>
        <p className="muted whitespace-pre-wrap">
          {r.summary?.replace(/^## ReviewPilot\n\n/, "").replace(/\*\*/g, "") ??
            "The summary is not available yet."}
        </p>
      </section>
      <section className="panel">
        <h2 className="mb-4 text-xl font-bold">Findings</h2>
        {files.length === 0 ? (
          <p className="muted">No findings recorded.</p>
        ) : (
          files.map((file) => (
            <div key={file} className="mb-6 last:mb-0">
              <h3 className="break-all font-mono text-sm font-bold">{file}</h3>
              {r.findings
                .filter((f) => f.file === file)
                .map((f) => (
                  <article
                    className="border-b border-slate-200 py-4 last:border-none dark:border-slate-800"
                    key={f.id}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={"pill " + (shade[f.severity] ?? "")}>
                        {f.severity}
                      </span>
                      <span className="muted text-xs">
                        {f.category} · line {f.line}{" "}
                        {f.side === "LEFT" ? "(removed)" : ""}
                      </span>
                      {f.feedback ? (
                        <span className="pill">{f.feedback}</span>
                      ) : null}
                    </div>
                    <h4 className="mt-2 font-semibold">{f.title}</h4>
                    <p className="muted mt-1 text-sm">{f.message}</p>
                    {f.suggestion ? (
                      <pre className="mt-3 overflow-auto rounded-md bg-slate-950 p-3 text-sm text-indigo-200">
                        {f.suggestion}
                      </pre>
                    ) : null}
                  </article>
                ))}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
