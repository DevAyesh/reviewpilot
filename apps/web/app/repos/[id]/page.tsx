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

const tokens = new Intl.NumberFormat("en-US");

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
    <div className="stack">
      <header className="small-stack">
        <Link href="/dashboard" className="crumb">
          Dashboard / Repository
        </Link>
        <h1 className="page-title">{data.name}</h1>
      </header>
      <section className="panel" aria-labelledby="recent-reviews">
        <div className="panel-head">
          <h2 id="recent-reviews">Recent reviews</h2>
        </div>
        {data.reviews.length === 0 ? (
          <p className="panel-body muted">
            No reviews yet. Open a non-draft pull request, or replay a local
            fixture.
          </p>
        ) : (
          data.reviews.map((review) => (
            <article key={review.id} className="review-row">
              <div className="small-stack">
                <Link
                  className="quiet-link review-link"
                  href={"/reviews/" + encodeURIComponent(review.id)}
                >
                  #{review.pr} {review.title}
                </Link>
                <time className="meta" dateTime={review.startedAt}>
                  {stamp(review.startedAt)}
                </time>
              </div>
              <dl className="review-meta">
                <div>
                  <dt>Status</dt>
                  <dd>
                    <span className="status" data-state={review.status}>
                      {review.status}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Findings</dt>
                  <dd>{review._count.findings}</dd>
                </div>
                <div>
                  <dt>Tokens</dt>
                  <dd>{tokens.format(review.tokensIn + review.tokensOut)}</dd>
                </div>
                <div>
                  <dt>Cost</dt>
                  <dd>{money(review.estimatedCost)}</dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>
                    {review.finishedAt
                      ? (
                          (Date.parse(review.finishedAt) -
                            Date.parse(review.startedAt)) /
                          1000
                        ).toFixed(1) + "s"
                      : "–"}
                  </dd>
                </div>
              </dl>
            </article>
          ))
        )}
      </section>
      <section className="panel" aria-labelledby="review-settings">
        <div className="panel-head">
          <h2 id="review-settings">Review settings</h2>
          <p className="muted">
            <small>
              <code>.reviewpilot.yml</code> on the default branch can override
              these values.
            </small>
          </p>
        </div>
        <div className="panel-body">
          <SettingsForm
            id={id}
            initial={data.settings}
            editable={data.canManage}
          />
        </div>
      </section>
    </div>
  );
}
