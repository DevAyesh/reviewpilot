import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { Env } from "../../../packages/shared/src/env.js";
import { GhId, RepoRef } from "../../../packages/shared/src/types.js";
import { requireWebOrigin } from "./request-safety.js";
const sessionShape = z.object({
  id: GhId,
  login: z.string().max(100),
  expires: z.number().int(),
});
type Session = z.infer<typeof sessionShape>;
const cookie = "rp_session",
  stateCookie = "rp_state";
const oauthState = z.object({
  state: z.string().regex(/^[a-f0-9]{64}$/),
  verifier: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
  expires: z.number().int(),
});
const oauthCode = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[a-zA-Z0-9._~-]+$/);
const oauthTtl = 10 * 60 * 1000;
export const pkceChallenge = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

export function session(req: Request): Session | null {
  const parsed = sessionShape.safeParse(req.signedCookies?.[cookie]);
  return parsed.success && parsed.data.expires > Date.now()
    ? parsed.data
    : null;
}
const ghUser = z.object({ id: GhId, login: z.string().max(100) });
const installs = z.object({
  installations: z.array(
    z.object({
      id: GhId,
      account: z.object({ login: z.string().max(100) }).nullish(),
    }),
  ),
});
const repositories = z.object({
  repositories: z.array(
    RepoRef.extend({
      owner: z.object({ login: z.string() }),
      permissions: z
        .object({
          admin: z.boolean().optional(),
          maintain: z.boolean().optional(),
        })
        .optional(),
    }),
  ),
});
export function auth(env: Env, db: PrismaClient) {
  const route = Router();
  route.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const base = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    signed: true,
    path: "/",
  };
  const callback =
    env.PUBLIC_API_URL.replace(/\/$/, "") + "/auth/github/callback";
  function issue(res: Response, user: z.infer<typeof ghUser>) {
    const maxAge = 30 * 60 * 1000;
    res.cookie(
      cookie,
      { ...user, expires: Date.now() + maxAge },
      { ...base, maxAge },
    );
    res.redirect(env.WEB_URL.replace(/\/$/, "") + "/dashboard");
  }
  route.get("/demo", (req, res) => {
    if (env.GITHUB_MODE !== "mock" || env.NODE_ENV === "production") {
      res.sendStatus(404);
      return;
    }
    if (req.get("sec-fetch-site") === "cross-site") {
      res.sendStatus(403);
      return;
    }
    issue(res, { id: "1", login: "demo" });
  });
  route.get("/github", (req, res) => {
    if (env.GITHUB_MODE !== "live" || !env.GITHUB_CLIENT_ID) {
      res.sendStatus(404);
      return;
    }
    if (req.get("sec-fetch-site") === "cross-site") {
      res.sendStatus(403);
      return;
    }
    const state = randomBytes(32).toString("hex");
    const verifier = randomBytes(32).toString("base64url");
    res.cookie(
      stateCookie,
      { state, verifier, expires: Date.now() + oauthTtl },
      {
        ...base,
        maxAge: oauthTtl,
      },
    );
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({
      client_id: env.GITHUB_CLIENT_ID,
      redirect_uri: callback,
      state,
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: "S256",
    }).toString();
    res.redirect(url.toString());
  });
  route.get("/github/callback", async (req, res) => {
    if (env.GITHUB_MODE !== "live") {
      res.sendStatus(404);
      return;
    }
    const state = req.query.state;
    const code = oauthCode.safeParse(req.query.code);
    const stored = oauthState.safeParse(req.signedCookies?.[stateCookie]);
    if (
      typeof state !== "string" ||
      !/^[a-f0-9]{64}$/.test(state) ||
      !stored.success ||
      stored.data.expires <= Date.now() ||
      !timingSafeEqual(Buffer.from(stored.data.state), Buffer.from(state)) ||
      !code.success
    ) {
      res.status(400).send("Invalid login state");
      return;
    }
    res.clearCookie(stateCookie, base);
    try {
      const signal = AbortSignal.timeout(20000);
      const exchange = await fetch(
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            client_id: env.GITHUB_CLIENT_ID,
            client_secret: env.GITHUB_CLIENT_SECRET,
            code: code.data,
            code_verifier: stored.data.verifier,
            redirect_uri: callback,
          }),
          signal,
          redirect: "error",
        },
      );
      if (!exchange.ok) throw new Error("OAuth failure");
      const { access_token: token } = z
        .object({ access_token: z.string().min(1) })
        .parse(await exchange.json());
      async function api(path: string) {
        const response = await fetch("https://api.github.com" + path, {
          headers: {
            authorization: "Bearer " + token,
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
          },
          signal,
          redirect: "error",
        });
        if (!response.ok)
          throw new Error("GitHub permission verification failed");
        return response.json() as Promise<unknown>;
      }
      const user = ghUser.parse(await api("/user"));
      const grants: Grant[] = [];
      for (let p = 1; p <= 10; p++) {
        const rows = installs.parse(
          await api("/user/installations?per_page=100&page=" + p),
        ).installations;
        for (const i of rows) {
          for (let r = 1; r <= 10; r++) {
            const repos = repositories.parse(
              await api(
                "/user/installations/" +
                  i.id +
                  "/repositories?per_page=100&page=" +
                  r,
              ),
            ).repositories;
            for (const repo of repos)
              grants.push({
                id: repo.id,
                installationId: i.id,
                account: i.account?.login ?? "unknown",
                fullName: repo.full_name,
                manage:
                  repo.permissions?.admin === true ||
                  repo.permissions?.maintain === true ||
                  repo.owner.login.toLowerCase() === user.login.toLowerCase(),
              });
            if (repos.length < 100) break;
          }
        }
        if (rows.length < 100) break;
      }
      await replaceGrants(db, user, grants);
      issue(res, user);
    } catch {
      res
        .status(502)
        .send("GitHub sign-in or installation access could not be verified.");
    }
  });
  route.post("/logout", requireWebOrigin(env.WEB_URL), (_req, res) => {
    res.clearCookie(cookie, base);
    res.redirect(303, env.WEB_URL);
  });
  return route;
}
type Grant = {
  id: string;
  installationId: string;
  account: string;
  fullName: string;
  manage: boolean;
};
export async function replaceGrants(
  db: PrismaClient,
  user: z.infer<typeof ghUser>,
  grants: Grant[],
) {
  const repos = [...new Map(grants.map((g) => [g.id, g])).values()];
  const installations = new Map(
    repos.map((g) => [g.installationId, g.account]),
  );
  await db.$transaction(async (tx) => {
    // Serialize concurrent replacements for this user before removing stale grants.
    await tx.user.upsert({
      where: { githubId: user.id },
      create: { githubId: user.id, login: user.login },
      update: { login: user.login },
    });
    await tx.repoGrant.deleteMany({ where: { userId: user.id } });
    if (!repos.length) return;
    await tx.installation.createMany({
      data: [...installations].map(([id, account]) => ({ id, account })),
      skipDuplicates: true,
    });
    // Keep active flags and installation ownership under webhook control.
    const count = await tx.$executeRaw`
      INSERT INTO "Repository" ("id", "installationId", "fullName")
      SELECT id, "installationId", "fullName"
      FROM jsonb_to_recordset(${JSON.stringify(repos)}::jsonb)
        AS r(id text, "installationId" text, "fullName" text)
      ORDER BY id
      ON CONFLICT ("id") DO UPDATE SET "fullName" = EXCLUDED."fullName"
      WHERE "Repository"."installationId" = EXCLUDED."installationId"`;
    if (count !== repos.length)
      throw new Error("Repository installation changed");
    await tx.repoGrant.createMany({
      data: repos.map((g) => ({
        userId: user.id,
        repoId: g.id,
        canManage: g.manage,
      })),
    });
  });
}
