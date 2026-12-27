import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";

const repo = resolve(import.meta.dirname, "../..");
const source = await mkdtemp(join(tmpdir(), "selfhost-codex-management-"));
const host = { id: 1, createdAt: "created", updatedAt: "original" };
const aliases = [host, { ...host, id: 2 }];
let generation = "epoch-1";
let user = 1;
let active = false;
let login = "chatgpt";
let quota;
let cli = "0.172.0";
let server = "0.172.0";
let latest = "0.180.0";
let registryOffline = false;
let managed = true;
let behavior = "success";
let pause;
const writes = [];
const disconnected = [];
const mocks = {
  h3: "export const readValidatedBody = async (event, parse) => parse(event.body); export const setResponseHeader = () => {};",
  errors: "export const defineGatewayEventHandler = handler => handler;",
  common:
    "export const requireRecord = value => { if (!value) throw Error('missing'); return value; };",
  memory:
    "export const currentGatewayUserId = () => fixture.user(); export const runWithGatewayUser = (_, task) => task();",
  "remote-hosts":
    "export const remoteHosts = { key: () => fixture.generation(), verifiedIdentityKey: () => 'verified', forEachAlias: (epoch, fn) => { if (fixture.generation() === epoch) fixture.aliases.forEach(h => fn(h.id)); } }; export const requiredGatewayUserId = () => fixture.user();",
  hosts:
    "export const hostStore = { getWithSecret: id => fixture.aliases.find(item => item.id === id) };",
  broker:
    "export const threadBroker = { getHostClient: async () => fixture.client, disconnectHostTransport: id => fixture.disconnected.push(id) };",
  "host-services": "export const sshConnections = fixture.ssh;",
  "codex-upgrade-log":
    "export const codexUpgradeLog = () => {}; export const codexUpgradeError = () => {};",
  "ssh-identity":
    "export const sshAccountIdentity = host => host.id === 3 ? 'other' : 'same-account';",
};
const originalFetch = globalThis.fetch;
try {
  execFileSync("python3", ["selfhost/gateway/materialize.py", source], { cwd: repo });
  globalThis.codexManagementFixture = {
    aliases,
    disconnected,
    generation: () => generation,
    user: () => user,
    client: {
      async request(method, params) {
        if (method === "account/rateLimits/read") {
          if (!quota) throw Error("private diagnostic");
          return quota;
        }
        if (method === "account/read")
          return { account: login ? { type: login, email: "private" } : null };
        if (method === "thread/loaded/list") {
          return params.cursor
            ? { data: ["second"], nextCursor: null }
            : { data: ["first"], nextCursor: "next" };
        }
        if (method === "thread/read") {
          assert.equal(params.includeTurns, false);
          const type = params.threadId === "second" && active ? "active" : "idle";
          return { thread: { id: params.threadId, status: { type } } };
        }
        throw Error(method);
      },
    },
    ssh: {
      connectionTokenFor: () => "token",
      async execIfConnected(_host, command) {
        if (command.includes("app-server daemon version")) {
          return {
            code: 0,
            stdout: JSON.stringify({
              status: "running",
              cliVersion: cli,
              appServerVersion: server,
              backend: managed ? "pid" : undefined,
              managedCodexVersion: managed ? server : null,
              socketPath: "private",
            }),
          };
        }
        writes.push(command);
        if (pause) {
          pause.started.resolve();
          await pause.finished.promise;
        }
        if (behavior === "failure") return { code: 1, stderr: "private" };
        if (command.includes("app-server daemon update --from-cli --yes")) server = cli;
        else {
          assert.match(command, /"\$CODEX_BIN" update/);
          if (behavior === "success") cli = latest;
        }
        return { code: 0, stdout: "private" };
      },
    },
  };
  globalThis.fetch = async (url) => {
    if (new URL(url).hostname === "registry.npmjs.org") {
      if (registryOffline || !latest) throw Error("offline");
      return Response.json({ name: "@openai/codex", version: latest });
    }
    assert.equal(new URL(url).hostname, "api.github.com");
    if (!latest) throw Error("offline");
    return Response.json({ tag_name: "rust-v" + latest, prerelease: false, draft: false });
  };
  const bundle = await build({
    stdin: {
      resolveDir: source,
      contents: `
        export { default } from "./server/api/selfhost/codex.post";
        export { submitCodexRequest } from "./server/utils/gateway/infra/codex/codex-maintenance";
      `,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    alias: { "~~": source },
    nodePaths: [join(repo, "node_modules")],
    plugins: [
      {
        name: "fixture-host",
        setup(plugin) {
          plugin.onResolve({ filter: /.*/ }, ({ path }) => {
            const name = path.split("/").at(-1);
            if (Object.hasOwn(mocks, name)) return { path: name, namespace: "fixture" };
          });
          plugin.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            contents: "const fixture = globalThis.codexManagementFixture; " + mocks[path],
          }));
        },
      },
    ],
  });
  const { default: handler, submitCodexRequest } = await import(
    "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64")
  );
  const api = async (operation, extra = {}) => {
    const result = await handler({
      body: { hostId: 1, operation, ...extra },
      context: { auth: { user: { id: user } } },
    });
    assert.ok(!JSON.stringify(result).includes("private"));
    return result;
  };
  const update = ({ confirmation }, hostId = 1) => api("update", { hostId, confirmation });
  const check = (hostId = 1) => api("check", { hostId });
  await assert.rejects(api("update", { command: "fixture" }));
  await assert.rejects(api("check", { hostId: 3 }));
  const normal = {
    limitId: "codex",
    planType: "plus",
    primary: { usedPercent: 0, windowDurationMins: 300 },
    secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: 1900000000 },
    credits: { hasCredits: true, balance: "0.12", unlimited: false },
    email: "private",
  };
  quota = { rateLimits: normal, accountId: "private" };
  assert.equal((await api("quota")).buckets[0].secondary.usedPercent, 100);
  quota.rateLimitsByLimitId = {
    codex: normal,
    spark: {
      limitName: "Spark",
      individualLimit: {
        used: "1.60",
        limit: "unlimited",
        remainingPercent: 100,
        resetsAt: 1900000000,
        unit: "usd",
      },
    },
  };
  quota.rateLimitResetCredits = { availableCount: 3, credits: [{ id: "private" }] };
  const limits = await api("quota");
  assert.equal(limits.plan, "plus");
  assert.equal(limits.resetCredits, 3);
  assert.deepEqual(
    limits.buckets.map((b) => b.id),
    ["codex", "spark"],
  );
  assert.equal(limits.buckets[1].individualLimit.used, "1.60");
  quota = null;
  login = "apiKey";
  assert.equal((await api("quota")).status, "apiKey");
  login = null;
  assert.equal((await api("quota")).status, "signedOut");
  login = "chatgpt";
  assert.equal((await api("quota")).status, "error");
  latest = null;
  assert.equal((await check()).latest, null);
  latest = "0.180.0";
  registryOffline = true;
  assert.equal((await check()).latest, latest);
  registryOffline = false;
  const first = await check();
  assert.equal(first.action, "cli");
  assert.equal((await update(first, 2)).status, "stale");
  const priorUser = await check();
  user++;
  assert.equal((await update(priorUser)).status, "stale");
  const priorEpoch = await check();
  generation = "epoch-2";
  assert.equal((await update(priorEpoch)).status, "stale");
  const priorVersion = await check();
  cli = "0.173.0";
  assert.equal((await update(priorVersion)).status, "stale");
  const pendingTurn = Promise.withResolvers();
  const turn = submitCodexRequest(host, "turn/start", () => pendingTurn.promise);
  assert.equal((await update(await check())).status, "busy");
  pendingTurn.resolve();
  await turn;
  active = true;
  assert.equal((await update(await check())).status, "busy");
  active = false;
  assert.equal(writes.length, 0);
  behavior = "failure";
  assert.equal((await update(await check())).status, "failed");
  behavior = "unchanged";
  assert.equal((await update(await check())).status, "unchanged");
  behavior = "success";
  const a = await check();
  const b = await check(2);
  pause = { started: Promise.withResolvers(), finished: Promise.withResolvers() };
  const pending = update(a);
  await pause.started.promise;
  await assert.rejects(
    submitCodexRequest(aliases[1], "turn/start", async () => true),
    /update in progress/,
  );
  assert.equal(await submitCodexRequest({ id: 3 }, "turn/start", async () => true), true);
  assert.equal(await submitCodexRequest(host, "thread/read", async () => true), true);
  const concurrent = update(b, 2);
  pause.finished.resolve();
  assert.equal((await pending).status, "updated");
  assert.equal(await submitCodexRequest(host, "turn/start", async () => true), true);
  assert.equal((await concurrent).status, "stale");
  assert.equal((await update(a)).status, "stale");
  assert.equal(writes.length, 3);
  managed = false;
  assert.equal((await check()).action, null);
  managed = true;
  const sync = await check();
  assert.equal(sync.action, "daemon");
  assert.deepEqual(disconnected, []);
  assert.equal((await update(sync)).status, "updated");
  assert.deepEqual(disconnected, [1, 2]);
  assert.equal(server, cli);
  assert.equal((await check()).action, null);
  latest = "0.179.1";
  assert.equal((await check()).action, null);
  assert.equal(writes.length, 4);
  process.stdout.write(
    "PASS Codex quota projection, authenticated version checks, busy, alias, stale and update verification\n",
  );
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.codexManagementFixture;
  await rm(source, { recursive: true, force: true });
}
