import { execFile } from "node:child_process";
import { readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const threadLockName = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.lock$/;
const codexProcessName = /^codex(?:$|-(?:aarch64|x86_64)(?:-|$))/i;
const commandOptions = { timeout: 4000, maxBuffer: 1024 * 1024 };

type Writer = { pid: string; inode: string };
type DurableTurn = { threadId: string; turnId: string; startedAt: number };
type RunningTurn = { threadId: string; turnId: string; writer: string };

async function readWriters(directory: string) {
  const owners = new Map<string, Writer | null>();
  const uid = process.getuid?.();
  if (uid === undefined) return owners;

  const { stdout } = await exec(
    "lsof",
    [
      "-nPw",
      "-a",
      "-u",
      String(uid),
      "-c",
      "codex",
      "-F0pcfain",
      "+d",
      directory,
    ],
    commandOptions,
  ).catch((error: NodeJS.ErrnoException & { stdout?: string }) => {
    // lsof 在关联目录中有不匹配的文件时也可能返回 1，同时输出已找到的描述符。
    if (Number(error.code) === 1 && typeof error.stdout === "string") {
      return { stdout: error.stdout };
    }
    throw error;
  });
  let pid = "";
  let command = "";
  let access = "";
  let inode = "";
  for (const token of stdout.split("\0")) {
    const field = token.trimStart();
    const tag = field[0];
    const value = field.slice(1);
    switch (tag) {
      case "p":
        pid = value;
        command = "";
        break;
      case "c":
        command = value;
        break;
      case "f":
        access = "";
        inode = "";
        break;
      case "a":
        access = value;
        break;
      case "i":
        inode = value;
        break;
      case "n": {
        const id = threadLockName.exec(basename(value))?.[1];
        if (!id || !/^\d+$/.test(pid) || !/^\d+$/.test(inode)) break;
        if (!codexProcessName.test(command) || access !== "u") break;
        const previous = owners.get(id);
        if (previous === undefined) owners.set(id, { pid, inode });
        else if (previous?.pid !== pid || previous.inode !== inode)
          owners.set(id, null);
        break;
      }
    }
  }
  return owners;
}

async function readProcessStarts(owners: ReadonlyMap<string, Writer | null>) {
  const pids = new Set<string>();
  for (const writer of owners.values()) if (writer) pids.add(writer.pid);
  const starts = new Map<string, number>();
  if (!pids.size) return starts;

  const { stdout } = await exec(
    "ps",
    ["-p", [...pids].join(","), "-o", "pid=", "-o", "lstart="],
    { ...commandOptions, env: { ...process.env, LC_ALL: "C", TZ: "UTC" } },
  ).catch((error: NodeJS.ErrnoException & { stdout?: string }) => {
    if (Number(error.code) === 1 && typeof error.stdout === "string") {
      return { stdout: error.stdout };
    }
    throw error;
  });
  for (const line of stdout.split("\n")) {
    const match = /^(\d+)\s+(.+)$/.exec(line.trim());
    if (!match) continue;
    const started = Date.parse(match[2] + " UTC") / 1000;
    if (Number.isFinite(started)) starts.set(match[1], started);
  }
  return starts;
}

async function readDurableTurns(database: string, threadIds: Iterable<string>) {
  // 所有 ID 来自 Codex 写锁文件名，已在 readWriters 严格校验为 UUID。
  const ids = [...threadIds].map((id) => "('" + id + "')").join(",");
  const query = [
    "WITH watched(thread_id) AS (VALUES " + ids + ")",
    "SELECT t.thread_id AS threadId, t.turn_id AS turnId, t.started_at AS startedAt",
    "FROM watched JOIN thread_turns AS t ON t.rowid = (",
    "  SELECT rowid FROM thread_turns WHERE thread_id = watched.thread_id",
    "  ORDER BY rollout_ordinal DESC LIMIT 1",
    ")",
    "WHERE t.status = 'inProgress' AND t.rollout_end_ordinal IS NULL",
    "AND t.completed_at IS NULL AND t.started_at > 0",
  ].join("\n");
  const { stdout } = await exec(
    "sqlite3",
    ["-batch", "-readonly", "-json", "-cmd", ".timeout 200", database, query],
    commandOptions,
  );
  return (stdout.trim() ? JSON.parse(stdout) : []) as DurableTurn[];
}

export async function readExternalThreadActivity(): Promise<
  RunningTurn[] | null
> {
  if (process.platform !== "darwin" && process.platform !== "linux")
    return null;
  const codexDirectory = resolve(
    process.env.CODEX_HOME || join(homedir(), ".codex"),
  );
  const sqliteDirectory = resolve(
    process.env.CODEX_SQLITE_HOME || codexDirectory,
  );
  const database = join(sqliteDirectory, "thread_history_1.sqlite");
  try {
    const directory = await realpath(
      join(codexDirectory, "thread-writer-locks"),
    ).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!directory) return [];
    const ids = (await readdir(directory)).flatMap((file) => {
      const match = threadLockName.exec(file);
      return match ? [match[1]] : [];
    });
    if (!ids.length) return [];
    const candidates = await readDurableTurns(database, ids);
    if (!candidates.length) return [];

    // 没有未结束回合时只读廉价的目录与索引，避免在闲置主机上反复枚举进程描述符。
    const owners = await readWriters(directory);
    if (!owners.size) return [];
    const [turns, processStarts] = await Promise.all([
      readDurableTurns(
        database,
        candidates.map((turn) => turn.threadId),
      ),
      readProcessStarts(owners),
    ]);
    const assessments = await Promise.all(
      turns.map(async (turn) => {
        const owner = owners.get(turn.threadId);
        const ownerStartedAt = owner && processStarts.get(owner.pid);
        if (!owner || ownerStartedAt == null || ownerStartedAt > turn.startedAt)
          return null;
        const lock = await stat(join(directory, turn.threadId + ".lock"), {
          bigint: true,
        }).catch(() => null);
        // 在只读 SQL 查询期间可能释放并替换写锁。按实际文件身份核对，进程或文件晚于回合时
        // 跳过接管旧历史的写者。没有终态的历史本身无法说明回合仍在执行。
        if (lock?.ino.toString() !== owner.inode) return null;
        if (Number(lock.birthtimeMs / 1000n) > turn.startedAt) return null;
        return {
          threadId: turn.threadId,
          turnId: turn.turnId,
          writer: owner.pid + ":" + ownerStartedAt + ":" + owner.inode,
        };
      }),
    );
    return assessments.filter((turn) => turn !== null);
  } catch {
    // 老版本或缺少只读诊断程序的主机继续使用 App Server 提供的状态。
    return null;
  }
}
