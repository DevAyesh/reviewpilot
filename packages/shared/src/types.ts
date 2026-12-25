import { z } from "zod";
export const categories = [
  "bug",
  "security",
  "performance",
  "error-handling",
  "readability",
  "testing",
  "best-practice",
] as const;
export const severities = [
  "info",
  "low",
  "medium",
  "high",
  "critical",
] as const;
const settingsFields = z
  .object({
    enabled: z.boolean().default(true),
    minSeverity: z.enum(severities).default("medium"),
    categories: z
      .array(z.enum(categories))
      .max(categories.length)
      .refine((v) => new Set(v).size === v.length)
      .default([...categories]),
    maxComments: z.number().int().min(0).max(50).default(20),
    ignore: z.array(z.string().min(1).max(160)).max(40).default([]),
    rules: z.string().max(1000).default(""),
    language: z
      .string()
      .regex(/^[\p{L} .-]{1,40}$/u)
      .default("English"),
  })
  .strict();
export const Settings = settingsFields;
// Zod 4 applies nested defaults even inside partial objects. Only supplied
// values may override dashboard settings or a previously stored preference.
const fields = settingsFields.shape;
export const SettingsOverride = z
  .strictObject({
    enabled: fields.enabled.removeDefault(),
    minSeverity: fields.minSeverity.removeDefault(),
    categories: fields.categories.removeDefault(),
    maxComments: fields.maxComments.removeDefault(),
    ignore: fields.ignore.removeDefault(),
    rules: fields.rules.removeDefault(),
    language: fields.language.removeDefault(),
  })
  .partial();
export type Settings = z.infer<typeof Settings>;
export function mergeSettings(db: unknown, file: unknown) {
  const override = SettingsOverride.parse(file ?? {});
  return Settings.parse({ ...Settings.parse(db ?? {}), ...override });
}
export const Finding = z
  .object({
    line: z.number().int().positive(),
    side: z.enum(["RIGHT", "LEFT"]),
    category: z.enum(categories),
    severity: z.enum(severities),
    confidence: z.number().min(0).max(1),
    title: z.string().trim().min(1).max(100),
    message: z.string().trim().min(1).max(900),
    suggestion: z
      .string()
      .max(500)
      .transform((value) => value.replace(/\p{Bidi_Control}/gu, ""))
      .nullable()
      .optional(),
  })
  .strict();
export const Findings = z
  .object({ findings: z.array(Finding).max(40) })
  .strict();
export const Summary = z
  .object({
    changed: z.string().max(320),
    risk: z.enum(["low", "medium", "high"]),
    concerns: z.array(z.string().max(200)).max(3),
  })
  .strict();
export type Finding = z.infer<typeof Finding>;
export const GhId = z.union([
  z.number().int().positive().safe().transform(String),
  z.string().regex(/^[1-9]\d{0,19}$/),
]);
export const RepoRef = z.object({
  id: GhId,
  full_name: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .max(200),
});
export const Sha = z.string().regex(/^[a-f0-9]{40}$/i);
export const PullEvent = z.object({
  action: z.string(),
  number: z.number().int().positive(),
  installation: z.object({ id: GhId }),
  repository: RepoRef,
  pull_request: z.object({
    head: z.object({ sha: Sha }),
    draft: z.boolean(),
    title: z.string().max(256),
    user: z.object({ type: z.string(), login: z.string().max(100) }),
  }),
});
export const InstallationEvent = z.object({
  action: z.string(),
  installation: z.object({
    id: GhId,
    account: z.object({ login: z.string().max(100) }).nullish(),
  }),
  repositories: z.array(RepoRef).max(2000).optional(),
  repositories_added: z.array(RepoRef).max(2000).optional(),
  repositories_removed: z.array(RepoRef).max(2000).optional(),
});
export const CommentEvent = z.object({
  action: z.string(),
  comment: z.object({
    id: GhId,
    body: z.string().max(65536),
    in_reply_to_id: GhId.optional(),
    user: z.object({ type: z.string() }),
  }),
  installation: z.object({ id: GhId }),
  repository: RepoRef,
});
export const JobSchema = z.object({
  repoId: GhId,
  installationId: GhId,
  fullName: RepoRef.shape.full_name,
  pr: z.number().int().positive(),
  sha: Sha,
  title: z.string().max(256),
  seq: z.string().regex(/^\d+$/),
});
export type ReviewJob = z.infer<typeof JobSchema>;
