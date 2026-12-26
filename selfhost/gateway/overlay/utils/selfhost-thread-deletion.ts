import { catalogEvents } from "./gateway/config/pinned-thread-events";
import { userConfigMutationService } from "./gateway/config/user-config-mutation-service";
import { gatewayLog } from "./gateway/logging";
import { gatewayEventStore } from "./gateway/state/gateway-events";
import { currentGatewayUserId } from "./gateway/state/memory";
import { remoteHosts } from "./gateway/state/remote-hosts";
import { runtimeConfigStore } from "./gateway/state/runtime-config";
import { threadMetadataStore } from "./gateway/state/thread-metadata";
import { threadSnapshotStore } from "./gateway/state/thread-snapshots";
import { threadTimelinePageStore } from "./gateway/state/thread-timeline-pages";
import { clearDeletedThreadUnread } from "./selfhost-thread-organization";

function discardAccountThread(hostId: number, threadId: string) {
  const userId = currentGatewayUserId();
  if (userId === null) return;
  try {
    clearDeletedThreadUnread(userId, hostId, threadId);
    threadMetadataStore.delete(hostId, threadId);
    const { pinnedThreads } = runtimeConfigStore.export();
    const remaining = pinnedThreads.filter(
      (pin) => pin.hostId !== hostId || pin.threadId !== threadId,
    );
    if (remaining.length !== pinnedThreads.length)
      userConfigMutationService.commit(userId, () =>
        runtimeConfigStore.replacePinnedThreads(remaining),
      );
  } catch {
    // 原生删除已经完成，派生组织数据清理错误不应让浏览器继续显示原会话。
    gatewayLog("warn", "gateway", "could not clear deleted thread navigation metadata");
  } finally {
    catalogEvents.publish(userId, { hostId, threadId });
  }
}

export function discardSelfhostThread(hostId: number, threadId: string) {
  if (currentGatewayUserId() === null) return;
  const remoteKey = remoteHosts.key(hostId);
  if (remoteKey === null) return discardAccountThread(hostId, threadId);
  // 原生删除后旧游标仍可命中分页缓存。三类缓存共用已验证的远端身份，不能仅按会话 ID 清理。
  threadSnapshotStore.deleteThread(remoteKey, threadId);
  threadTimelinePageStore.deleteThread(remoteKey, threadId);
  gatewayEventStore.deleteThread(remoteKey, threadId);
  remoteHosts.forEachAlias(remoteKey, (aliasId) => discardAccountThread(aliasId, threadId));
}
