import { z } from "zod";

const hostId = z.number().int().positive();
export const codexRequest = z.discriminatedUnion("operation", [
  z.strictObject({ hostId, operation: z.literal("quota") }),
  z.strictObject({ hostId, operation: z.literal("check") }),
  z.strictObject({ hostId, operation: z.literal("update"), confirmation: z.uuid() }),
]);

const percent = z.number().min(0).max(100);
const timestamp = z.number().int().nonnegative().max(8_640_000_000_000).nullish();
const label = z.string().trim().max(200);
const windowSchema = z.object({
  usedPercent: percent,
  windowDurationMins: z.number().int().positive().nullish(),
  resetsAt: timestamp,
});
export const codexLimit = z.object({
  primary: windowSchema.nullish(),
  secondary: windowSchema.nullish(),
  credits: z
    .object({ hasCredits: z.boolean(), unlimited: z.boolean(), balance: label.nullish() })
    .nullish(),
  individualLimit: z
    .object({
      unit: z.enum(["credit", "usd"]).optional(),
      used: label,
      limit: label,
      remainingPercent: percent,
      resetsAt: timestamp,
    })
    .nullish(),
});
const bucket = codexLimit.extend({ id: label.min(1), name: label });
export const codexQuota = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("available"),
    plan: label.nullable(),
    buckets: z.array(bucket),
    resetCredits: z.number().int().nonnegative().nullable(),
  }),
  z.object({ status: z.enum(["apiKey", "signedOut", "unavailable", "error"]) }),
]);
export type CodexQuota = z.infer<typeof codexQuota>;

export const versionNumber = z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u);
export const stableVersion = z.string().regex(/^\d+\.\d+\.\d+$/u);
export const codexVersions = z.object({
  cli: versionNumber,
  server: versionNumber.nullable(),
  managed: z.boolean(),
  latest: stableVersion.nullable(),
  action: z.enum(["cli", "daemon"]).nullable(),
  confirmation: z.uuid().nullable(),
});
export type CodexVersions = z.infer<typeof codexVersions>;
export const codexUpdate = z.object({
  status: z.enum(["updated", "busy", "stale", "unchanged", "failed", "unverified"]),
});
export type CodexUpdate = z.infer<typeof codexUpdate>;
