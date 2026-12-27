import type { HostWithSecret } from "../ssh/ssh-types";
import { remoteUpgradeTargetKey } from "./codex-upgrade-target";

// 同一物理 RPC 的多个浏览器或主机别名可能同时发起开轮和更新。只在准入期间
// 记录未响应的写入，已接纳的任务是否空闲始终由远端 Thread 状态判定。
const pending = new Map<string, number>();
const updating = new Set<string>();
const startsWork = new Set([
  "turn/start",
  "turn/steer",
  "thread/queue/add",
  "review/start",
  "thread/compact/start",
]);

export function submitCodexRequest<T>(
  host: HostWithSecret,
  method: string,
  send: () => Promise<T>,
) {
  if (!startsWork.has(method)) return send();
  const key = remoteUpgradeTargetKey(host);
  if (updating.has(key))
    return Promise.reject(new Error("Codex update in progress. Retry after it finishes."));
  const sendAndRelease = async () => {
    pending.set(key, (pending.get(key) ?? 0) + 1);
    try {
      return await send();
    } finally {
      const remaining = (pending.get(key) ?? 1) - 1;
      if (remaining) pending.set(key, remaining);
      else pending.delete(key);
    }
  };
  return sendAndRelease();
}

export function beginCodexMaintenance(host: HostWithSecret) {
  const key = remoteUpgradeTargetKey(host);
  if (updating.has(key) || pending.has(key)) return null;
  updating.add(key);
  return () => updating.delete(key);
}
