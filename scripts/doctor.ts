import "dotenv/config";
import { pathToFileURL } from "node:url";
import { App } from "@octokit/app";
import { Octokit } from "@octokit/rest";
import { quietSdkLog } from "../packages/shared/src/provider-log.js";
import { PrismaClient } from "@prisma/client";
import { Redis } from "ioredis";
import OpenAI from "openai";
import { envSchema, type Env } from "../packages/shared/src/env.js";

type Result = "PASS" | "FAIL" | "SKIP";
type DoctorRow = { check: string; status: Result; detail: string };
type Probe = (env: Env, signal: AbortSignal) => Promise<void>;
type ListInstallations = (signal: AbortSignal) => Promise<boolean>;
export type DoctorProbes = {
  database: Probe;
  redis: Probe;
  github: (env: Env) => Promise<ListInstallations>;
  openai: Probe;
};
const probes: DoctorProbes = {
  async database(env) {
    const url = new URL(env.DATABASE_URL);
    for (const key of ["connect_timeout", "pool_timeout", "socket_timeout"])
      url.searchParams.set(key, "3");
    const db = new PrismaClient({ datasourceUrl: url.toString() });
    try {
      await db.$queryRaw`SELECT 1`;
    } finally {
      await db.$disconnect();
    }
  },
  async redis(env, signal) {
    const redis = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      connectTimeout: 3000,
      commandTimeout: 3000,
      maxRetriesPerRequest: 0,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    redis.on("error", () => {});
    const stop = () => redis.disconnect();
    signal.addEventListener("abort", stop, { once: true });
    try {
      await redis.connect();
      if ((await redis.ping()) !== "PONG") throw new Error("Redis unavailable");
    } finally {
      signal.removeEventListener("abort", stop);
      stop();
    }
  },
  async github(env) {
    const app = new App({
      appId: env.GITHUB_APP_ID!,
      Octokit: Octokit.defaults({ log: quietSdkLog }),
      privateKey: env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    });
    // Exercise Octokit's real JWT generation without exposing the result.
    const auth = await app.octokit.auth({ type: "app" });
    if (
      !auth ||
      typeof auth !== "object" ||
      !("type" in auth) ||
      auth.type !== "app" ||
      !("token" in auth) ||
      typeof auth.token !== "string" ||
      !auth.token
    )
      throw new Error("App JWT unavailable");
    return async (signal) => {
      const { data } = await app.octokit.request("GET /app/installations", {
        per_page: 1,
        request: { signal },
      });
      return data.length > 0;
    };
  },
  async openai(env, signal) {
    const client = new OpenAI({
      apiKey: env.OPENAI_API_KEY,
      timeout: 4000,
      maxRetries: 0,
      logLevel: "off",
    });
    // Metadata only: no inference request, diff, or generated tokens.
    await client.models.retrieve(env.OPENAI_MODEL, { signal });
  },
};

async function bounded<T>(
  probe: (signal: AbortSignal) => Promise<T>,
  ms: number,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Probe timed out"));
        }, ms);
      }),
      probe(controller.signal),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function row(check: string, status: Result, detail: string): DoctorRow {
  return { check, status, detail };
}

async function githubChecks(
  env: Env,
  github: DoctorProbes["github"],
  ms: number,
) {
  const jwt = "GitHub App JWT",
    installations = "GitHub installations";
  if (env.GITHUB_MODE === "mock")
    return [
      row(jwt, "SKIP", "GitHub mock mode."),
      row(installations, "SKIP", "GitHub mock mode."),
    ];
  let list: ListInstallations;
  try {
    list = await bounded(() => github(env), ms);
  } catch {
    return [
      row(jwt, "FAIL", "Check the App ID and private key."),
      row(installations, "SKIP", "App JWT was not created."),
    ];
  }
  const signed = row(jwt, "PASS", "JWT created locally.");
  try {
    const installed = await bounded(list, ms);
    return [
      signed,
      row(
        installations,
        "PASS",
        installed ? "At least one installation." : "No installations yet.",
      ),
    ];
  } catch {
    return [
      signed,
      row(
        installations,
        "FAIL",
        "Check network, App ID/key pair, and system clock.",
      ),
    ];
  }
}

export async function runDoctor(
  input: NodeJS.ProcessEnv,
  external: DoctorProbes = probes,
  ms = 5000,
): Promise<DoctorRow[]> {
  const secret = (input.GITHUB_WEBHOOK_SECRET ?? "").trim();
  const webhook =
    secret.length >= 16 &&
    (!secret.startsWith("local-demo") || input.GITHUB_MODE !== "live")
      ? row("Webhook secret", "PASS", "Set locally; GitHub match not checked.")
      : row("Webhook secret", "FAIL", "Set a non-demo secret for live use.");
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const keys = [
      ...new Set(parsed.error.issues.flatMap((issue) => issue.path)),
    ].filter((key) => typeof key === "string" && /^[A-Z_]+$/.test(key));
    return [
      row(
        "Environment",
        "FAIL",
        "Check .env.example for: " + keys.join(", ") + ".",
      ),
      webhook,
      ...[
        "PostgreSQL",
        "Redis",
        "GitHub App JWT",
        "GitHub installations",
        "LLM provider",
      ].map((name) => row(name, "SKIP", "Invalid environment.")),
    ];
  }
  const env = parsed.data;
  async function check(
    name: string,
    probe: Probe,
    success: string,
    failure: string,
  ) {
    try {
      await bounded((signal) => probe(env, signal), ms);
      return row(name, "PASS", success);
    } catch {
      // SDK errors may contain credential-bearing URLs, headers, or bodies.
      return row(name, "FAIL", failure);
    }
  }
  const [database, redis, github, llm] = await Promise.all([
    check(
      "PostgreSQL",
      external.database,
      "SELECT 1 succeeded.",
      "Check DATABASE_URL and service availability.",
    ),
    check(
      "Redis",
      external.redis,
      "PING succeeded.",
      "Check REDIS_URL and service availability.",
    ),
    githubChecks(env, external.github, ms),
    env.LLM_PROVIDER === "mock"
      ? row("LLM provider", "SKIP", "Mock provider; no network required.")
      : check(
          "LLM provider",
          external.openai,
          "OpenAI model metadata reachable.",
          "Check OPENAI_API_KEY, OPENAI_MODEL, and network access.",
        ),
  ]);
  return [
    row(
      "Environment",
      "PASS",
      env.REVIEW_DRY_RUN ? "Dry-run mode." : "Dry-run disabled.",
    ),
    webhook,
    database,
    redis,
    ...github,
    llm,
  ];
}

export function formatDoctor(rows: DoctorRow[]) {
  return [
    "Check                 Result  Detail",
    "--------------------  ------  -----------------------------------------",
    ...rows.map(
      ({ check, status, detail }) =>
        check.padEnd(22) + status.padEnd(8) + detail,
    ),
  ].join("\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const rows = await runDoctor(process.env);
    const code = rows.some((entry) => entry.status === "FAIL") ? 1 : 0;
    // Flush output, then exit even if a timed-out client is still closing.
    process.stdout.write(formatDoctor(rows) + "\n", () => process.exit(code));
  } catch {
    process.stdout.write("Doctor could not complete safely.\n", () =>
      process.exit(1),
    );
  }
}
