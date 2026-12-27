import { randomUUID } from "node:crypto";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import type { AgentRpcClient } from "./gateway/agent/provider-adapter";
import { beginCodexMaintenance } from "./gateway/infra/codex/codex-maintenance";
import { CodexUpgradeCoordinator } from "./gateway/infra/codex/codex-upgrade-queue";
import { compareSemver } from "./gateway/infra/codex/codex-version";
import { sshConnections } from "./gateway/infra/host-services";
import {
  codexRemoteDaemonPayload,
  codexRemotePayload,
  remoteLoginShellCommand,
} from "./gateway/infra/ssh/remote-command";
import type { HostWithSecret } from "./gateway/infra/ssh/ssh-types";
import { threadBroker } from "./gateway/runtime/broker";
import { hostRuntimeFingerprint } from "./gateway/runtime/host-runtime-fingerprint";
import { hostStore } from "./gateway/state/hosts";
import { remoteHosts, requiredGatewayUserId } from "./gateway/state/remote-hosts";
import {
  stableVersion,
  versionNumber,
  type CodexUpdate,
  type CodexVersions,
} from "./selfhost-codex-contract";

const coordinator = new CodexUpgradeCoordinator();
const confirmations = new LRUCache<string, string>({ max: 512, ttl: 5 * 60_000 });
const release = z.object({
  tag_name: z.string().startsWith("rust-v"),
  prerelease: z.literal(false),
  draft: z.literal(false),
});
const daemonInfo = z.object({
  cliVersion: versionNumber,
  appServerVersion: versionNumber.nullable(),
  managedCodexVersion: versionNumber.nullish(),
  backend: z.string().nullish(),
});

async function latestRelease() {
  // 同一出口的浏览器共用 GitHub 匿名请求限额，优先查询官方包的稳定标签。
  try {
    const response = await fetch("https://registry.npmjs.org/@openai%2fcodex/latest", {
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) {
      const pkg = z.object({ name: z.literal("@openai/codex"), version: stableVersion });
      return pkg.parse(await response.json()).version;
    }
  } catch {
    // npm 不可达时仍可从官方 release 检查。两个来源都不能向远端提供任意命令。
  }
  try {
    const response = await fetch("https://api.github.com/repos/openai/codex/releases/latest", {
      signal: AbortSignal.timeout(8_000),
      headers: { "User-Agent": "codex-web" },
    });
    if (!response.ok) return null;
    const { tag_name } = release.parse(await response.json());
    return stableVersion.parse(tag_name.slice("rust-v".length));
  } catch {
    return null;
  }
}

function leaseFor(host: HostWithSecret) {
  const epoch = remoteHosts.key(host.id);
  const identity = remoteHosts.verifiedIdentityKey(host.id);
  const token = sshConnections.connectionTokenFor(host);
  if (!epoch || !identity || !token) throw Error("Connect to the SSH host first");
  const sameTransport = () => {
    const current = hostStore.getWithSecret(host.id);
    return (
      current &&
      current.createdAt === host.createdAt &&
      current.updatedAt === host.updatedAt &&
      hostRuntimeFingerprint(current) === hostRuntimeFingerprint(host) &&
      sshConnections.connectionTokenFor(host) === token
    );
  };
  return {
    scope: [requiredGatewayUserId(), host.id, host.createdAt, host.updatedAt, epoch],
    current: () => sameTransport() && remoteHosts.key(host.id) === epoch,
    releaseOldServer() {
      // 官方重启完成时，旧代理的关闭事件可能还在路上。仅释放仍绑定旧世代的
      // RPC，沿用重连时的订阅恢复路径，防止下一次额度查询发到已退出的进程。
      remoteHosts.forEachAlias(epoch, (hostId) => threadBroker.disconnectHostTransport(hostId));
    },
    // daemon 重启会释放 RPC 租约，复读只允许复用原 SSH 连接，不向替换后的主机重新拨号。
    async exec(payload: string, timeoutMs: number) {
      if (!sameTransport()) throw Error("SSH connection changed");
      const result = await sshConnections.execIfConnected(host, remoteLoginShellCommand(payload), {
        timeoutMs,
        maxOutputBytes: 256 * 1024,
      });
      if (!result || !sameTransport()) throw Error("SSH connection changed");
      return result;
    },
  };
}
type Lease = ReturnType<typeof leaseFor>;

async function installedVersions(lease: Lease) {
  const result = await lease.exec(codexRemoteDaemonPayload("version"), 20_000);
  if (result.code !== 0) throw Error("Cannot read Codex versions");
  const state = daemonInfo.parse(JSON.parse(result.stdout));
  return {
    cli: state.cliVersion,
    server: state.appServerVersion,
    managed: state.backend === "pid",
    selected: state.managedCodexVersion ?? null,
  };
}

type Installation = Awaited<ReturnType<typeof installedVersions>>;
function updateAction(
  { cli, server, managed, selected }: Installation,
  latest: string | null,
): CodexVersions["action"] {
  if (
    !latest ||
    !server ||
    ![cli, server, selected ?? cli].every((v) => stableVersion.safeParse(v).success)
  )
    return null;
  if (compareSemver(server, latest) > 0 || (selected && compareSemver(selected, latest) > 0))
    return null;
  if (compareSemver(cli, latest) < 0) return "cli";
  if (managed && selected && compareSemver(selected, cli) <= 0 && compareSemver(server, cli) < 0)
    return "daemon";
  return null;
}

async function inspect(lease: Lease) {
  const [installed, latest] = await Promise.all([installedVersions(lease), latestRelease()]);
  const action = updateAction(installed, latest);
  const binding = JSON.stringify([lease.scope, installed, latest, action]);
  return { installed, latest, action, binding };
}

export async function checkCodex(host: HostWithSecret): Promise<CodexVersions> {
  const lease = leaseFor(host);
  const { installed, latest, action, binding } = await inspect(lease);
  if (!lease.current()) throw Error("SSH connection changed");
  const confirmation = action ? randomUUID() : null;
  if (confirmation) confirmations.set(confirmation, binding);
  const { cli, server, managed } = installed;
  return { cli, server, managed, latest, action, confirmation };
}

const loaded = z.object({ data: z.array(z.string().min(1)), nextCursor: z.string().nullish() });
const metadata = z.object({
  thread: z.object({ id: z.string(), status: z.object({ type: z.string() }) }),
});
async function isIdle(client: AgentRpcClient) {
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = loaded.parse(
      await client.request("thread/loaded/list", { cursor, limit: 100 }, 15_000),
    );
    for (let i = 0; i < page.data.length; i += 5) {
      const idle = await Promise.all(
        page.data.slice(i, i + 5).map(async (threadId) => {
          const { thread } = metadata.parse(
            await client.request("thread/read", { threadId, includeTurns: false }, 15_000),
          );
          return thread.id === threadId && thread.status.type === "idle";
        }),
      );
      if (!idle.every(Boolean)) return false;
    }
    cursor = page.nextCursor ?? null;
    if (cursor && cursors.has(cursor)) return false;
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return true;
}

export async function updateCodex(
  host: HostWithSecret,
  client: AgentRpcClient,
  confirmation: string,
): Promise<CodexUpdate> {
  const expected = confirmations.get(confirmation);
  confirmations.delete(confirmation);
  if (!expected) return { status: "stale" };
  const lease = leaseFor(host);
  return coordinator.run<CodexUpdate>(host, async () => {
    if (!lease.current()) return { status: "stale" };
    const { action, latest, installed, binding } = await inspect(lease);
    if (!action || !latest || binding !== expected) return { status: "stale" };
    const release = beginCodexMaintenance(host);
    if (!release) return { status: "busy" };
    try {
      if (!(await isIdle(client))) return { status: "busy" };
      if (!lease.current()) return { status: "stale" };
      // 安装方式由当前 CLI 自行识别，绝不将未知的安装回退为全局 npm 安装。
      const command =
        action === "cli"
          ? codexRemotePayload('cd "$HOME" && exec "$CODEX_BIN" update </dev/null')
          : codexRemoteDaemonPayload("update --from-cli --yes");
      const result = await lease.exec(command, 10 * 60_000);
      const after = await installedVersions(lease);
      if (after.server !== installed.server) lease.releaseOldServer();
      if (result.code !== 0) return { status: "failed" };
      const verified =
        action === "cli"
          ? after.cli === latest
          : after.managed && after.selected === installed.cli && after.server === installed.cli;
      return { status: verified ? "updated" : "unchanged" };
    } catch {
      return { status: "unverified" };
    } finally {
      release();
    }
  });
}
