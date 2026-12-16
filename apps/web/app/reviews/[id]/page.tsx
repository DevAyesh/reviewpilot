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

export default async function ReviewDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const review = await get<Review>("/api/reviews/" + encodeURIComponent(id));
  const grouped = new Map<string, Finding[]>();
  for (const finding of review.findings) {
    const current = grouped.get(finding.file) ?? [];
    current.push(finding);
    grouped.set(finding.file, current);
  }
  const githubRepo = review.repo.fullName
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  return (
    <div className="stack">
      <header className="page-intro">
        <div className="small-stack">
          <Link
            href={"/repos/" + encodeURIComponent(review.repoId)}
            className="crumb"
          >
            Repository / Pull request
          </Link>
          <p className="meta">PR #{review.pr}</p>
          <h1 className="page-title">{review.title}</h1>
          <div className="inline-meta">
            <span className="status" data-state={review.status}>
              {review.status}
            </span>
            <time className="meta" dateTime={review.startedAt}>
              {stamp(review.startedAt)}
            </time>
            <span className="meta">{money(review.estimatedCost)}</span>
          </div>
        </div>
        <a
          className="button button-outline"
          href={"https://github.com/" + githubRepo + "/pull/" + review.pr}
        >
          Open on GitHub
        </a>
      </header>
      <section className="panel">
        <div className="panel-head">
          <h2>Summary</h2>
        </div>
        <p className="panel-body summary-text">
          {review.summary
            ?.replace(/^## ReviewPilot\n\n/, "")
            .replace(/\*\*/g, "") ?? "The summary is not available yet."}
        </p>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>
            Findings <small className="meta">({review.findings.length})</small>
          </h2>
        </div>
        {!grouped.size ? (
          <p className="panel-body muted">No findings recorded.</p>
        ) : (
          [...grouped].map(([file, findings]) => (
            <div key={file} className="file-block">
              <h3 className="file-head">{file}</h3>
              {findings.map((finding) => (
                <article className="finding" key={finding.id}>
                  <div className="finding-gutter meta" aria-hidden="true">
                    {finding.side === "LEFT" ? "−" : "+"}
                    {finding.line}
                  </div>
                  <div className="finding-content">
                    <div className="inline-meta">
                      <span className="chip" data-severity={finding.severity}>
                        {finding.severity}
                      </span>
                      <span className="meta">
                        {finding.category} · line {finding.line}
                        {finding.side === "LEFT" ? " (removed)" : ""}
                      </span>
                      {finding.feedback && (
                        <span className="chip">{finding.feedback}</span>
                      )}
                    </div>
                    <h4>{finding.title}</h4>
                    <p>{finding.message}</p>
                    {finding.suggestion && (
                      <pre
                        className="suggestion"
                        aria-label="Suggested replacement"
                      >
                        {finding.suggestion}
                      </pre>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
