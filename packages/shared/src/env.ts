import { z } from "zod";
const n = (fallback: number, max: number) =>
  z.coerce.number().int().positive().max(max).default(fallback);
export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: n(4000, 65535),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
    WEB_URL: z.string().url().default("http://localhost:3000"),
    GITHUB_WEBHOOK_SECRET: z.string().min(16),
    SESSION_SECRET: z.string().min(32),
    METRICS_TOKEN: z
      .string()
      .min(32)
      .max(256)
      .regex(/^[A-Za-z0-9._~+/=-]+$/)
      .optional(),
    GITHUB_APP_ID: z
      .string()
      .regex(/^[1-9]\d*$/)
      .optional(),
    GITHUB_APP_PRIVATE_KEY: z.string().optional(),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    GITHUB_APP_SLUG: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    GITHUB_MODE: z.enum(["live", "mock"]).default("mock"),
    REVIEW_DRY_RUN: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    LLM_PROVIDER: z.enum(["mock", "openai"]).default("mock"),
    OPENAI_API_KEY: z.string().min(1).optional(),
    OPENAI_MODEL: z.string().min(1).default("gpt-4.1-mini"),
    OPENAI_INPUT_USD_PER_MILLION: z.coerce.number().min(0).default(0),
    OPENAI_OUTPUT_USD_PER_MILLION: z.coerce.number().min(0).default(0),
    MAX_FILES: n(60, 300),
    MAX_LINES_PER_FILE: n(450, 2000),
    MAX_TOKENS_PER_REVIEW: n(24000, 100000),
    MONTHLY_TOKEN_BUDGET: n(1500000, 1000000000),
    WORKER_CONCURRENCY: n(2, 12),
    REVIEW_RETENTION_DAYS: z.coerce.number().int().min(0).max(36500).default(0),
    FAILED_CHECKPOINT_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(0)
      .max(36500)
      .default(0),
    JOB_TIMEOUT_MS: n(120000, 600000),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    TRUSTED_PROXY_IPS: z
      .string()
      .default("")
      .transform((s) =>
        s
          .split(",")
          .map((ip) => ip.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.union([z.ipv4(), z.ipv6()]))),
  })
  .superRefine((v, c) => {
    const required = (key: keyof typeof v) => {
      if (!v[key])
        c.addIssue({
          code: "custom",
          path: [key],
          message: "Required in this mode",
        });
    };
    if (v.GITHUB_MODE === "live")
      for (const key of [
        "GITHUB_APP_ID",
        "GITHUB_APP_PRIVATE_KEY",
        "GITHUB_CLIENT_ID",
        "GITHUB_CLIENT_SECRET",
        "GITHUB_APP_SLUG",
      ] as const)
        required(key);
    if (v.LLM_PROVIDER === "openai") required("OPENAI_API_KEY");
    if (v.NODE_ENV === "production") {
      required("METRICS_TOKEN");
      if (v.GITHUB_MODE === "mock")
        c.addIssue({
          code: "custom",
          path: ["GITHUB_MODE"],
          message: "Mock GitHub is local-only",
        });
      for (const key of ["PUBLIC_API_URL", "WEB_URL"] as const)
        if (!v[key].startsWith("https://"))
          c.addIssue({
            code: "custom",
            path: [key],
            message: "HTTPS required in production",
          });
      for (const key of ["SESSION_SECRET", "GITHUB_WEBHOOK_SECRET"] as const)
        if (v[key].startsWith("local-demo"))
          c.addIssue({
            code: "custom",
            path: [key],
            message: "Replace the demo secret",
          });
    }
  });
export type Env = z.infer<typeof envSchema>;
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const r = envSchema.safeParse(source);
  if (!r.success)
    throw new Error(
      "Invalid configuration: " +
        r.error.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join("; "),
    );
  return r.data;
}
