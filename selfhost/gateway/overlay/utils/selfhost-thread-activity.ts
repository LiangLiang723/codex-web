import { z } from "zod";
import { sshConnections } from "./gateway/infra/host-services";
import type { HostWithSecret } from "./gateway/infra/ssh/ssh-types";
import { hostSessionEvents } from "./gateway/runtime/host-session-events";
import { hostStore } from "./gateway/state/hosts";
import {
  currentGatewayUserId,
  runWithGatewayUser,
} from "./gateway/state/memory";
import { callWorkspace } from "./selfhost-workspace";

const observedTurn = z.object({
  threadId: z.uuid(),
  turnId: z.string().min(1).max(128),
  writer: z.string().regex(/^\d+:\d+:\d+$/),
});
const activitySchema = z.array(observedTurn).nullable();
type ObservedTurn = z.infer<typeof observedTurn>;
type Listener = (hostId: number) => void;
type AccountActivity = {
  listeners: Set<Listener>;
  hosts: Map<number, HostActivity>;
};

const accounts = new Map<number, AccountActivity>();
const emptyActivity: ReadonlySet<string> = new Set();
const sampleInterval = 2000;
const unavailableInterval = 15000;

class HostActivity {
  running = emptyActivity;
  private readonly previous = new Map<string, ObservedTurn>();
  private readonly retired = new Map<string, string>();
  private timer?: ReturnType<typeof setTimeout>;
  private readonly stopOnSessionClosed: () => void;

  constructor(
    private readonly account: AccountActivity,
    private readonly userId: number,
    private readonly hostId: number,
    readonly connectionKey: string,
  ) {
    this.stopOnSessionClosed = hostSessionEvents.onClosed((event) => {
      if (event.userId === userId && event.hostId === hostId)
        this.dispose(true);
    });
  }

  start() {
    if (this.current())
      void runWithGatewayUser(this.userId, () => this.sample());
  }

  dispose(notify = false) {
    if (!this.current()) return;
    this.account.hosts.delete(this.hostId);
    clearTimeout(this.timer);
    this.stopOnSessionClosed();
    if (notify) this.publish(emptyActivity);
  }

  private current() {
    return this.account.hosts.get(this.hostId) === this;
  }

  private publish(running: ReadonlySet<string>, latestTurnChanged = false) {
    const previous = this.running;
    this.running = running;
    if (
      !latestTurnChanged &&
      previous.size === running.size &&
      [...previous].every((id) => running.has(id))
    )
      return;
    for (const listener of this.account.listeners) listener(this.hostId);
  }

  private update(turns: ObservedTurn[]) {
    const next = new Map(turns.map((turn) => [turn.threadId, turn]));
    // 原生进程退出时，磁盘上的最后一轮可能保留 inProgress。已经观察到写者消失或换人的
    // 回合不能再用新的写锁认领，同一会话下一次发起的回合可以继续显示。
    for (const [id, previous] of this.previous) {
      const observed = next.get(id);
      if (
        !observed ||
        (observed.turnId === previous.turnId &&
          observed.writer !== previous.writer)
      ) {
        this.retired.delete(id);
        this.retired.set(id, previous.turnId);
      }
    }
    const latestTurnChanged = [...this.running].some((id) => {
      const current = next.get(id);
      return (
        current !== undefined &&
        current.turnId !== this.previous.get(id)?.turnId
      );
    });
    this.previous.clear();
    const running = new Set<string>();
    for (const [id, turn] of next) {
      this.previous.set(id, turn);
      if (this.retired.get(id) === turn.turnId) continue;
      this.retired.delete(id);
      running.add(id);
    }
    if (this.retired.size > 512) {
      for (const id of this.retired.keys()) {
        this.retired.delete(id);
        if (this.retired.size <= 512) break;
      }
    }
    this.publish(running, latestTurnChanged);
  }

  private async sample() {
    let turns: ObservedTurn[] | null = null;
    try {
      const host = hostStore.getWithSecret(this.hostId);
      if (
        !host ||
        sshConnections.connectionKeyFor(host) !== this.connectionKey
      ) {
        this.dispose(true);
        return;
      }
      turns = activitySchema.parse(
        await callWorkspace(host, {
          channel: "thread-activity",
          method: "read",
          args: [],
        }),
      );
    } catch {
      // SSH 断开、旧 worker 或不支持该原生历史格式时，本次只撤下外部执行投影。
    }
    if (!this.current()) return;

    if (turns === null) this.publish(emptyActivity);
    else this.update(turns);
    if (!this.current()) return;
    this.timer = setTimeout(
      () => this.start(),
      turns === null ? unavailableInterval : sampleInterval,
    );
    this.timer.unref();
  }
}

export function subscribeExternalThreadActivity(
  userId: number,
  listener: Listener,
) {
  const account = accounts.get(userId) ?? {
    listeners: new Set<Listener>(),
    hosts: new Map(),
  };
  accounts.set(userId, account);
  account.listeners.add(listener);
  return () => {
    account.listeners.delete(listener);
    if (account.listeners.size) return;
    accounts.delete(userId);
    for (const watch of account.hosts.values()) watch.dispose();
  };
}

export function externalThreadActivity(
  host: HostWithSecret,
): ReadonlySet<string> {
  const userId = currentGatewayUserId();
  if (userId === null) return emptyActivity;
  const account = accounts.get(userId);
  if (!account) return emptyActivity;

  let connectionKey: string;
  try {
    connectionKey = sshConnections.connectionKeyFor(host);
  } catch {
    return emptyActivity;
  }
  const existing = account.hosts.get(host.id);
  if (existing?.connectionKey === connectionKey) return existing.running;

  existing?.dispose(true);
  const watch = new HostActivity(account, userId, host.id, connectionKey);
  account.hosts.set(host.id, watch);
  watch.start();
  return emptyActivity;
}
