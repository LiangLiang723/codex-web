import { z } from "zod";
import type { AgentRpcClient } from "./gateway/agent/provider-adapter";
import { codexLimit, codexQuota, type CodexQuota } from "./selfhost-codex-contract";

const label = z.string().trim().max(200).nullish();
const snapshot = codexLimit.extend({ limitId: label, limitName: label, planType: label });
const limitsResponse = z.object({
  rateLimits: snapshot.nullish(),
  rateLimitsByLimitId: z.record(z.string(), snapshot).nullish(),
  rateLimitResetCredits: z.object({ availableCount: z.number().int().nonnegative() }).nullish(),
});
const accountResponse = z.object({
  account: z.object({ type: z.string() }).nullable(),
  requiresOpenaiAuth: z.boolean().optional(),
});

function projectUsage(value: unknown): CodexQuota {
  const { rateLimits, rateLimitsByLimitId, rateLimitResetCredits } = limitsResponse.parse(value);
  // 旧字段通常是 codex 组的镜像。以多组读数覆盖对应组，仍保留只有旧字段才有的组。
  const limits = new Map<string, z.infer<typeof snapshot>>();
  if (rateLimits) limits.set(rateLimits.limitId || "codex", rateLimits);
  for (const [key, limit] of Object.entries(rateLimitsByLimitId ?? {})) {
    limits.set(limit.limitId || key, limit);
  }
  const buckets = [];
  let plan = rateLimits?.planType ?? null;
  for (const [id, limit] of limits) {
    plan ??= limit.planType ?? null;
    const { primary, secondary, credits, individualLimit } = limit;
    if (primary || secondary || individualLimit || credits?.unlimited || credits?.balance != null) {
      buckets.push({
        id,
        name: limit.limitName || (id === "codex" ? "Codex" : id),
        primary,
        secondary,
        credits,
        individualLimit,
      });
    }
  }
  const resetCredits = rateLimitResetCredits?.availableCount ?? null;
  if (!buckets.length && resetCredits === null) return { status: "unavailable" };
  return codexQuota.parse({ status: "available", plan, buckets, resetCredits });
}

export async function readCodexQuota(client: AgentRpcClient): Promise<CodexQuota> {
  let fallback: CodexQuota = { status: "error" };
  try {
    const quota = projectUsage(
      await client.request("account/rateLimits/read", { excludeResetCreditDetails: true }, 20_000),
    );
    if (quota.status === "available") return quota;
    fallback = quota;
  } catch (error) {
    const reason = z.object({ rpcData: z.object({ reason: z.literal("usageUnavailable") }) });
    if (reason.safeParse(error).success) fallback = { status: "unavailable" };
  }
  // 默认提供商也可能为 API Key 提供支出额度。只有无数据时才查登录类型辅助说明。
  try {
    const { account, requiresOpenaiAuth } = accountResponse.parse(
      await client.request("account/read", { refreshToken: false }, 10_000),
    );
    if (account?.type === "apiKey") return { status: "apiKey" };
    if (!account) return { status: requiresOpenaiAuth === false ? "unavailable" : "signedOut" };
  } catch {
    // 账号查询失败不应将额度接口错误误报为未登录。
  }
  return fallback;
}
