import { Prisma, type PrismaClient } from "@prisma/client";
import { EventJob } from "../../../packages/shared/src/events.js";
import {
  Settings,
  type ReviewJob,
} from "../../../packages/shared/src/types.js";
export async function processEvent(
  input: unknown,
  db: PrismaClient,
  enqueue: (job: ReviewJob) => Promise<unknown>,
) {
  const e = EventJob.parse(input);
  const next = await db.$transaction(
    async (tx) => {
      if (
        await tx.webhookDelivery.findUnique({
          where: { deliveryId: e.delivery },
        })
      ) {
        if (e.event === "pull_request") {
          const p = e.payload;
          const head = await tx.pullHead.findUnique({
            where: { repoId_pr: { repoId: p.repository.id, pr: p.number } },
          });
          if (head?.sha === p.pull_request.head.sha)
            return {
              repoId: p.repository.id,
              installationId: p.installation.id,
              fullName: p.repository.full_name,
              pr: p.number,
              sha: head.sha,
              seq: head.seq.toString(),
              title: p.pull_request.title,
            };
        }
        return;
      }
      let result: ReviewJob | undefined;
      if (
        e.event === "installation" ||
        e.event === "installation_repositories"
      ) {
        const p = e.payload;
        if (["created", "deleted", "added", "removed"].includes(p.action)) {
          const deleted = p.action === "deleted";
          const id = p.installation.id;
          await tx.installation.upsert({
            where: { id },
            create: {
              id,
              account: p.installation.account?.login ?? "unknown",
              active: !deleted,
            },
            update: {
              active: !deleted,
              ...(p.installation.account?.login
                ? { account: p.installation.account.login }
                : {}),
            },
          });
          if (deleted)
            await tx.repository.updateMany({
              where: { installationId: id },
              data: { active: false },
            });
          else
            for (const r of p.repositories ?? p.repositories_added ?? [])
              await tx.repository.upsert({
                where: { id: r.id },
                create: { id: r.id, installationId: id, fullName: r.full_name },
                update: {
                  installationId: id,
                  fullName: r.full_name,
                  active: true,
                },
              });
          if (p.repositories_removed?.length)
            await tx.repository.updateMany({
              where: {
                installationId: id,
                id: { in: p.repositories_removed.map((r) => r.id) },
              },
              data: { active: false },
            });
        }
      }
      if (e.event === "pull_request_review_comment") {
        const p = e.payload;
        if (
          p.action === "created" &&
          p.comment.user.type !== "Bot" &&
          p.comment.in_reply_to_id &&
          /^ignore\b/i.test(p.comment.body.trim())
        ) {
          await tx.finding.updateMany({
            where: {
              githubCommentId: p.comment.in_reply_to_id,
              review: {
                repoId: p.repository.id,
                repo: { installationId: p.installation.id },
              },
            },
            data: { feedback: "ignored" },
          });
        }
      }
      if (e.event === "pull_request") {
        const p = e.payload;
        const repo = await tx.repository.findUnique({
          where: { id: p.repository.id },
          include: { installation: true, settings: true },
        });
        if (
          repo?.active &&
          repo.installation.active &&
          repo.installationId === p.installation.id &&
          Settings.parse(repo.settings?.value ?? {}).enabled
        ) {
          const sha = p.pull_request.head.sha;
          const head = await tx.pullHead.upsert({
            where: { repoId_pr: { repoId: repo.id, pr: p.number } },
            create: { repoId: repo.id, pr: p.number, sha },
            update: { sha, seq: { increment: 1 } },
          });
          result = {
            repoId: repo.id,
            installationId: p.installation.id,
            fullName: p.repository.full_name,
            pr: p.number,
            sha,
            seq: head.seq.toString(),
            title: p.pull_request.title,
          };
        }
      }
      await tx.webhookDelivery.create({ data: { deliveryId: e.delivery } });
      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  if (next) await enqueue(next);
}
