import { createHash } from "node:crypto";
import { App } from "@octokit/app";
import { Octokit } from "@octokit/rest";
import { quietSdkLog } from "../../../packages/shared/src/provider-log.js";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import type { Env } from "../../../packages/shared/src/env.js";
import type { ReviewJob } from "../../../packages/shared/src/types.js";
import {
  InvalidRepoConfig,
  inlineBody,
  type GitHubReview,
  type Positioned,
} from "./review.js";
import type { ChangedFile } from "./diff.js";
const patchSchema = z.object({
  path: z.string().min(1).max(800),
  status: z.string(),
  patch: z.string().optional(),
  changes: z.number().int().nonnegative().optional(),
});
function repo(job: ReviewJob) {
  const [owner, repo] = job.fullName.split("/");
  if (!owner || !repo) throw new Error("Invalid repository name");
  return { owner, repo, pull_number: job.pr };
}
function code(error: unknown) {
  return typeof error === "object" && error !== null && "status" in error
    ? Number(error.status)
    : 0;
}
export function decodeRepoConfig(text: string): unknown {
  try {
    return parse(text, { maxAliasCount: 0, uniqueKeys: true });
  } catch {
    throw new InvalidRepoConfig();
  }
}
type GitHubFile = {
  filename: string;
  status: string;
  patch?: string;
  changes: number;
};
export async function collectChangedFiles(
  pages: AsyncIterable<{ data: GitHubFile[] }>,
  limit = 300,
) {
  const files: ChangedFile[] = [];
  for await (const page of pages) {
    for (const f of page.data) {
      if (files.length === limit) {
        return [
          ...files,
          {
            path: "Additional changed files",
            status: "skipped",
            skipReason: "GitHub fetch limit of " + limit + " files",
          },
        ];
      }
      files.push({
        path: f.filename,
        status: f.status,
        patch: f.patch,
        changes: f.changes,
      });
    }
  }
  return files;
}
export function makeGitHub(env: Env): GitHubReview {
  if (env.GITHUB_MODE === "mock") return new MockGitHub();
  const app = new App({
    appId: env.GITHUB_APP_ID!,
    privateKey: env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    Octokit: Octokit.defaults({ log: quietSdkLog }),
  });
  const octokit = (job: ReviewJob) =>
    app.getInstallationOctokit(Number(job.installationId));
  const request = (signal: AbortSignal) => ({ signal });
  async function comments(job: ReviewJob, id: number, signal: AbortSignal) {
    const gh = await octokit(job);
    const r = await gh.paginate(gh.rest.pulls.listCommentsForReview, {
      ...repo(job),
      review_id: id,
      per_page: 100,
      request: request(signal),
    });
    return r.map((c) => ({
      id: String(c.id),
      path: c.path,
      line: c.line ?? null,
      side: c.side ?? "RIGHT",
      body: c.body,
    }));
  }
  return {
    async pull(job, signal) {
      const gh = await octokit(job);
      const { data: p } = await gh.rest.pulls.get({
        ...repo(job),
        request: request(signal),
      });
      return {
        sha: p.head.sha,
        title: p.title,
        body: p.body ?? "",
        draft: p.draft === true,
        closed: p.state === "closed",
        bot: p.user?.type === "Bot" || Boolean(p.user?.login.endsWith("[bot]")),
      };
    },
    async files(job, signal) {
      const gh = await octokit(job);
      return collectChangedFiles(
        gh.paginate.iterator(gh.rest.pulls.listFiles, {
          ...repo(job),
          per_page: 100,
          request: request(signal),
        }),
      );
    },
    async config(job, signal) {
      const gh = await octokit(job),
        { owner, repo: name } = repo(job);
      try {
        const { data } = await gh.rest.repos.getContent({
          owner,
          repo: name,
          path: ".reviewpilot.yml",
          request: request(signal),
        });
        if (
          Array.isArray(data) ||
          data.type !== "file" ||
          !("content" in data) ||
          data.size > 8000
        )
          throw new InvalidRepoConfig();
        return decodeRepoConfig(
          Buffer.from(data.content, "base64").toString("utf8"),
        );
      } catch (e) {
        if (code(e) === 404) return {};
        throw e;
      }
    },
    async previous(job, marker, signal) {
      const gh = await octokit(job);
      // Match this app's author, not a marker that another user pasted.
      for await (const page of gh.paginate.iterator(gh.rest.pulls.listReviews, {
        ...repo(job),
        per_page: 100,
        request: request(signal),
      })) {
        const r = page.data.find(
          (r) =>
            r.user?.login === env.GITHUB_APP_SLUG + "[bot]" &&
            r.body?.endsWith(marker),
        );
        if (r)
          return {
            id: String(r.id),
            comments: await comments(job, r.id, signal),
          };
      }
      return null;
    },
    async comment(job, body, items, signal) {
      const gh = await octokit(job);
      const { data } = await gh.rest.pulls.createReview({
        ...repo(job),
        commit_id: job.sha,
        event: "COMMENT",
        body,
        comments: items.map((f) => ({
          path: f.file,
          line: f.line,
          side: f.side,
          body: inlineBody(f),
        })),
        request: request(signal),
      });
      return {
        id: String(data.id),
        comments: items.length ? await comments(job, data.id, signal) : [],
      };
    },
  };
}
export class MockGitHub implements GitHubReview {
  private posted = new Map<
    string,
    {
      body: string;
      id: string;
      comments: Array<{
        path: string;
        id: string;
        line: number;
        side: string;
        body: string;
      }>;
    }
  >();
  async pull(job: ReviewJob, signal: AbortSignal) {
    signal.throwIfAborted();
    return {
      sha: job.sha,
      title: job.title,
      body: "Demo fixture",
      draft: false,
      closed: false,
      bot: false,
    };
  }
  async files(_job: ReviewJob, signal: AbortSignal) {
    signal.throwIfAborted();
    return z
      .array(patchSchema)
      .parse(JSON.parse(await readFile("fixtures/changed-files.json", "utf8")));
  }
  async config() {
    return {};
  }
  async previous(job: ReviewJob, marker: string) {
    return (
      [...this.posted.entries()].find(
        ([key, p]) =>
          key.startsWith(job.repoId + "/" + job.pr + "/") &&
          p.body.endsWith(marker),
      )?.[1] ?? null
    );
  }
  async comment(
    job: ReviewJob,
    body: string,
    items: Positioned[],
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const digest = createHash("sha256")
      .update(JSON.stringify([job.repoId, job.pr, job.sha, body]))
      .digest("hex");
    const id = BigInt("0x" + digest.slice(0, 14)).toString();
    const result = {
      id,
      body,
      comments: items.map((f, i) => ({
        id: id + String(i + 1).padStart(2, "0"),
        path: f.file,
        line: f.line,
        side: f.side,
        body: inlineBody(f),
      })),
    };
    this.posted.set(job.repoId + "/" + job.pr + "/" + id, result);
    return result;
  }
}
