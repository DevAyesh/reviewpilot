import type { PrismaClient } from "@prisma/client";
import { Finding } from "../../../packages/shared/src/types.js";
import type { Positioned, ReviewStore } from "./review.js";
const monthFloor = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
export function store(db: PrismaClient, mock = false): ReviewStore {
  return {
    async options(job) {
      const repo = await db.repository.findUnique({
        where: { id: job.repoId },
        include: {
          settings: true,
          installation: true,
          heads: { where: { pr: job.pr }, take: 1 },
        },
      });
      return {
        active: Boolean(
          repo?.active &&
          repo.installation.active &&
          repo.installationId === job.installationId &&
          (!mock || repo.heads[0]?.sha === job.sha),
        ),
        config: repo?.settings?.value ?? {},
      };
    },
    async begin(job) {
      const { repoId, pr, sha, title } = job;
      const row = await db.review.upsert({
        where: { repoId_pr_headSha: { repoId, pr, headSha: sha } },
        create: { repoId, pr, headSha: sha, title, status: "running" },
        update: {},
      });
      return {
        id: row.id,
        done: ["completed", "skipped"].includes(row.status),
      };
    },
    async monthlyUsed(job, date) {
      const a = await db.review.aggregate({
        where: {
          repo: { installationId: job.installationId },
          startedAt: { gte: monthFloor(date) },
        },
        _sum: { tokensIn: true, tokensOut: true },
      });
      return (a._sum.tokensIn ?? 0) + (a._sum.tokensOut ?? 0);
    },
    async claimBudgetNotice(job, date) {
      const r = await db.budgetNotice.createMany({
        data: {
          installationId: job.installationId,
          month: monthFloor(date).toISOString().slice(0, 7),
        },
        skipDuplicates: true,
      });
      return r.count === 1;
    },
    async prior(job) {
      const found = await db.finding.findMany({
        where: {
          review: { repoId: job.repoId, pr: job.pr, status: "completed" },
        },
        select: { fingerprint: true },
      });
      return new Set(found.map((f) => f.fingerprint));
    },
    async staged(id) {
      const r = await db.review.findUniqueOrThrow({
        where: { id },
        include: { findings: true },
      });
      if (r.status !== "staged" || !r.summary) return null;
      return {
        stats: {
          summary: r.summary,
          input: r.tokensIn,
          output: r.tokensOut,
          cost: Number(r.estimatedCost),
        },
        items: r.findings.map((f): Positioned => ({
          ...Finding.parse({
            line: f.line,
            side: f.side,
            category: f.category,
            severity: f.severity,
            confidence: f.confidence,
            title: f.title,
            message: f.message,
            suggestion: f.suggestion,
          }),
          file: f.file,
          fingerprint: f.fingerprint,
        })),
      };
    },
    async stage(id, s, items) {
      await db.$transaction([
        db.finding.deleteMany({ where: { reviewId: id } }),
        db.review.update({
          where: { id },
          data: {
            status: "staged",
            summary: s.summary,
            tokensIn: s.input,
            tokensOut: s.output,
            estimatedCost: s.cost,
            findings: {
              create: items.map((f) => ({
                ...f,
                suggestion: f.suggestion ?? null,
              })),
            },
          },
        }),
      ]);
    },
    async finish(id, status, note, posted) {
      await db.$transaction(async (tx) => {
        await tx.review.update({
          where: { id },
          data: {
            status,
            summary: note,
            finishedAt: new Date(),
            githubReviewId: posted?.id,
          },
        });
        for (const c of posted?.comments ?? []) {
          const fp = /<!-- reviewpilot-finding:([a-f0-9]{64}) -->\s*$/.exec(
            c.body,
          )?.[1];
          if (fp)
            await tx.finding.updateMany({
              where: { reviewId: id, fingerprint: fp },
              data: { githubCommentId: c.id },
            });
        }
      });
    },
  };
}
