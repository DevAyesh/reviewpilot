import { Router, json } from "express";
import type { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { session } from "./auth.js";
import { requireWebOrigin } from "./request-safety.js";
import {
  GhId,
  Settings,
  SettingsOverride,
} from "../../../packages/shared/src/types.js";
import type { Env } from "../../../packages/shared/src/env.js";
export function dashboard(env: Env, db: PrismaClient) {
  const r = Router();
  const mock = env.GITHUB_MODE === "mock";
  const where = (id: string): Prisma.RepositoryWhereInput => ({
    active: true,
    installation: { active: true },
    ...(mock ? { id: "102" } : { grants: { some: { userId: id } } }),
  });
  r.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!session(req)) {
      res.sendStatus(401);
      return;
    }
    next();
  });
  r.get("/me", (req, res) => {
    const u = session(req)!;
    res.json({ login: u.login, mock });
  });
  r.get("/repos", async (req, res) => {
    const u = session(req)!;
    const repos = await db.repository.findMany({
      where: where(u.id),
      include: {
        installation: { select: { account: true } },
        settings: true,
        grants: { where: { userId: u.id }, select: { canManage: true } },
      },
      orderBy: { fullName: "asc" },
      take: 200,
    });
    res.json(
      repos.map((x) => ({
        id: x.id,
        name: x.fullName,
        account: x.installation.account,
        enabled: Settings.parse(x.settings?.value ?? {}).enabled,
        canManage: mock || Boolean(x.grants[0]?.canManage),
      })),
    );
  });
  r.get("/repos/:id", async (req, res) => {
    const id = GhId.safeParse(req.params.id);
    if (!id.success) {
      res.sendStatus(400);
      return;
    }
    const u = session(req)!;
    const repo = await db.repository.findFirst({
      where: { AND: [where(u.id), { id: id.data }] },
      include: {
        settings: true,
        grants: { where: { userId: u.id }, select: { canManage: true } },
        reviews: {
          take: 30,
          orderBy: { startedAt: "desc" },
          include: { _count: { select: { findings: true } } },
        },
      },
    });
    if (!repo) {
      res.sendStatus(404);
      return;
    }
    res.json({
      name: repo.fullName,
      settings: Settings.parse(repo.settings?.value ?? {}),
      canManage: mock || Boolean(repo.grants[0]?.canManage),
      reviews: repo.reviews,
    });
  });
  r.patch(
    "/repos/:id/settings",
    requireWebOrigin(env.WEB_URL),
    json({ limit: "8kb", inflate: false }),
    async (req, res) => {
      if (!req.is("application/json")) {
        res.sendStatus(403);
        return;
      }
      const id = GhId.safeParse(req.params.id),
        value = SettingsOverride.safeParse(req.body);
      if (!id.success || !value.success) {
        res.status(400).json({ error: "Invalid repository settings" });
        return;
      }
      const u = session(req)!;
      const updated = await db.$transaction(async (tx) => {
        const repo = await tx.repository.findFirst({
          where: {
            AND: [
              where(u.id),
              { id: id.data },
              ...(mock
                ? []
                : [{ grants: { some: { userId: u.id, canManage: true } } }]),
            ],
          },
          include: { settings: true },
        });
        if (!repo) return null;
        const previous = Settings.parse(repo.settings?.value ?? {});
        const settings = Settings.parse({
          ...previous,
          ...value.data,
        });
        await tx.repoSettings.upsert({
          where: { repoId: repo.id },
          create: { repoId: repo.id, value: settings },
          update: { value: settings },
        });
        const fields = (Object.keys(settings) as (keyof Settings)[]).filter(
          (key) =>
            JSON.stringify(previous[key]) !== JSON.stringify(settings[key]),
        );
        if (fields.length)
          await tx.settingsAudit.create({
            data: { repoId: repo.id, actorId: u.id, fields },
          });
        return settings;
      });
      if (!updated) {
        res.sendStatus(404);
        return;
      }
      res.json(updated);
    },
  );
  r.get("/reviews/:id", async (req, res) => {
    const id = z
      .string()
      .regex(/^c[a-z0-9]{20,32}$/)
      .safeParse(req.params.id);
    if (!id.success) {
      res.sendStatus(400);
      return;
    }
    const review = await db.review.findFirst({
      where: { id: id.data, repo: where(session(req)!.id) },
      include: {
        repo: { select: { fullName: true } },
        findings: { orderBy: [{ file: "asc" }, { line: "asc" }] },
      },
    });
    if (!review) {
      res.sendStatus(404);
      return;
    }
    res.json(review);
  });
  r.get("/stats", async (req, res) => {
    const visible = where(session(req)!.id);
    const lastWeek = new Date(Date.now() - 7 * 86400000);
    const [reviews, cost, counts, ignored] = await Promise.all([
      db.review.count({
        where: { repo: visible, startedAt: { gte: lastWeek } },
      }),
      db.review.aggregate({
        where: { repo: visible },
        _sum: { estimatedCost: true },
      }),
      db.finding.groupBy({
        by: ["category"],
        where: { review: { repo: visible, status: "completed" } },
        _count: { _all: true },
      }),
      db.finding.groupBy({
        by: ["category"],
        where: { feedback: "ignored", review: { repo: visible } },
        _count: { _all: true },
      }),
    ]);
    res.json({
      reviews,
      cost: cost._sum.estimatedCost ?? "0",
      categories: counts.map((c) => ({
        category: c.category,
        count: c._count._all,
      })),
      ignored: ignored.map((c) => ({
        category: c.category,
        count: c._count._all,
      })),
    });
  });
  return r;
}
