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
      if (row.status === "failed") {
        await db.review.update({
          where: { id: row.id, status: "failed" },
          data: { status: "running", failure: null, finishedAt: null },
        });
      }
      return {
        id: row.id,
        done: ["completed", "skipped"].includes(row.status),
      };
    },
    async monthlyUsed(job, date) {
      const a = await db.modelCall.aggregate({
        where: {
          installationId: job.installationId,
          createdAt: {
            gte: monthFloor(date),
            lt: new Date(
              Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
            ),
          },
        },
        _sum: { tokensIn: true, tokensOut: true, reservedTokens: true },
      });
      return (
        (a._sum.tokensIn ?? 0) +
        (a._sum.tokensOut ?? 0) +
        (a._sum.reservedTokens ?? 0)
      );
    },
    async resume(reviewId, installationId) {
      // The worker owns the installation lock. Unfinished calls from the
      // previous window may have been billed, so retain their reservations.
      const where = { reviewId, installationId };
      const [, calls, checkpoints] = await db.$transaction([
        db.modelCall.updateMany({
          where: { ...where, status: "pending" },
          data: { status: "uncertain" },
        }),
        db.modelCall.findMany({
          where,
          select: {
            tokensIn: true,
            tokensOut: true,
            reservedTokens: true,
            status: true,
            kind: true,
            requestKey: true,
          },
        }),
        db.reviewCheckpoint.findMany({
          where: { reviewId, review: { repo: { installationId } } },
          select: { key: true, result: true },
        }),
      ]);
      return {
        used: calls.reduce(
          (n, c) => n + c.tokensIn + c.tokensOut + c.reservedTokens,
          0,
        ),
        invalid: new Set(
          calls
            .filter((c) => c.status === "invalid")
            .map((c) => c.kind + ":" + c.requestKey),
        ),
        results: new Map(checkpoints.map((c) => [c.key, c.result])),
      };
    },
    async reserve(call, reservedTokens) {
      await db.modelCall.create({
        data: { ...call, reservedTokens, status: "pending" },
      });
    },
    async release(call) {
      await db.modelCall.updateMany({
        where: { ...call, status: { in: ["pending", "uncertain"] } },
        data: {
          status: "rejected",
          reservedTokens: 0,
          completedAt: new Date(),
        },
      });
    },
    async settle(call, usage, result) {
      const { reviewId, requestKey: key, kind } = call;
      await db.$transaction(async (tx) => {
        const updated = await tx.modelCall.updateMany({
          where: { ...call, status: { in: ["pending", "uncertain"] } },
          data: {
            status: result ? "completed" : "invalid",
            completedAt: new Date(),
            tokensIn: usage.input,
            tokensOut: usage.output,
            estimatedCost: usage.cost,
            reservedTokens: 0,
          },
        });
        if (!updated.count) return;
        const review = await tx.review.update({
          where: { id: reviewId },
          select: { status: true },
          data: {
            tokensIn: { increment: usage.input },
            tokensOut: { increment: usage.output },
            estimatedCost: { increment: usage.cost },
          },
        });
        // A late response can still be billable after another worker finished.
        if (
          result &&
          review.status !== "completed" &&
          review.status !== "skipped"
        )
          await tx.reviewCheckpoint.createMany({
            data: {
              reviewId,
              key,
              kind: kind === "repair" ? "findings" : kind,
              result,
            },
            skipDuplicates: true,
          });
      });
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
        if (status === "completed" || status === "skipped")
          await tx.reviewCheckpoint.deleteMany({ where: { reviewId: id } });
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
