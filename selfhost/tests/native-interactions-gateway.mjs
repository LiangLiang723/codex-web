import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "esbuild";

const repo = resolve(import.meta.dirname, "../..");
const work = await mkdtemp(join(tmpdir(), "zcode-native-interactions-"));
const source = process.argv[2] ?? join(work, "gateway");
const mocks = {
  "@posva/event-emitter": "export { EventEmitter } from 'node:events';",
  memory:
    "export const currentGatewayUserId = () => 1; export const bindGatewayUser = (callback) => callback;",
  "remote-hosts": "export const remoteHosts = { key: () => globalThis.interactionFixtureEpoch };",
  "thread-snapshots": "export const threadSnapshotStore = {};",
  "thread-timeline-pages": "export const threadTimelinePageStore = {};",
  "host-services": "export const sshConnections = {}; export const remoteFiles = globalThis.nativeAttachmentFixture;",
  hosts: "export const hostStore = { getWithSecret: (id) => id === 1 ? { id } : undefined };",
  "host-events": "export const hostLifecycleBus = {};",
  "ssh-identity": "export const sshEndpointIdentity = () => 'fixture';",
  "remote-command": "export const remoteLoginShellCommand = () => '';",
  rpc: "export const CodexRpcClient = class {};",
  "runtime-log": "export const runtimeLog = () => {};",
  "accepted-user-message": "export const recordAcceptedUserMessage = (input) => globalThis.nativeAcceptedFixture.push(input.content);",
  "thread-attachments": "export const sendWithUploadedFiles = (client, hostId, threadId, files, send) => send();",
  broker: "export const threadBroker = globalThis.fixtureBroker;",
  "thread-metadata": "export const threadMetadataStore = {};",
  h3: "export const createError = (options) => Error(options.statusMessage);",
};

try {
  if (!process.argv[2])
    execFileSync("python3", [join(repo, "selfhost/gateway/materialize.py"), source], {
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
    });
  const { outputFiles } = await build({
    stdin: {
      resolveDir: source,
      contents: `
        export { mapCodexNotification } from './server/utils/gateway/agent/providers/codex/codex-event-mapper';
        export { pendingServerRequests } from './server/utils/gateway/runtime/pending-server-requests';
        export { applyEventToOpenSnapshot } from './server/utils/gateway/runtime/open-snapshot-events';
        export { gatewayEventStore } from './server/utils/gateway/state/gateway-events';
        export { ThreadTurnCommandService } from './server/utils/gateway/runtime/turn-commands';
        export { prepareNativeTurnInput } from './server/utils/gateway/runtime/native-turn-attachments';
        export { SharedCodexClient } from './server/utils/gateway/infra/rpc/shared-codex-client';
        export { realtimeClientMessageSchema } from './shared/runtime/realtime/client-message-schema';
        export { startTurnFromRealtime } from './server/utils/gateway/realtime/turn-start';
        export { steerTurnFromRealtime } from './server/utils/gateway/realtime/turn-steer';
        export { buildThreadStartParams } from './server/utils/gateway/protocol/thread-payload';
        export { threadStartSchema } from './server/utils/gateway/http/validation/threads';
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
        name: "fixture-owned-transport",
        setup(plugin) {
          plugin.onResolve({ filter: /.*/ }, ({ path }) => {
            const name = Object.hasOwn(mocks, path) ? path : path.split("/").at(-1);
            if (mocks[name]) return { path: name, namespace: "fixture" };
          });
          plugin.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            contents: mocks[path],
          }));
        },
      },
    ],
  });
  const reads = [];
  globalThis.nativeAcceptedFixture = [];
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEElEQVR4nGNgaPjwH4xhDABQ1Am9Enjc5wAAAABJRU5ErkJggg==", "base64");
  globalThis.nativeAttachmentFixture = {
    async openRemoteFile(host, path, { maxSize }) {
      reads.push({ host, path, maxSize });
      if (path.endsWith("/missing.png")) throw Error("Attachment missing");
      return { size: png.length, stream: (await import("node:stream")).Readable.from([png.subarray(0, 12), png.subarray(12)]) };
    },
  };
  globalThis.fixtureBroker = {};
  const {
    startTurnFromRealtime, steerTurnFromRealtime, buildThreadStartParams, threadStartSchema,
    mapCodexNotification,
    pendingServerRequests,
    applyEventToOpenSnapshot,
    gatewayEventStore,
    ThreadTurnCommandService,
    prepareNativeTurnInput,
    SharedCodexClient,
    realtimeClientMessageSchema,
  } = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
  );
  const host = { id: 1 };
  const threadId = "fixture-thread";
  const turnId = "fixture-turn";
  const files = [
    { name: "资料.md", path: "/fixture/资料.md", mimeType: "text/markdown", isImage: false, size: 122 },
    { name: "shot.png", path: "/fixture/shot.png", mimeType: "image/png", isImage: true, size: png.length },
    { name: "missing.png", path: "/fixture/missing.png", mimeType: "image/png", isImage: true, size: 1 },
    { name: "large.png", path: "/fixture/large.png", mimeType: "image/png", isImage: true, size: 20 * 1024 * 1024 },
  ];
  const pasted = {
    name: "pasted.txt",
    path: "/fixture/.codex/attachments/00000000-0000-4000-8000-000000000001/pasted.txt",
    mimeType: "text/plain",
    isImage: false,
    size: 12,
    sourceKind: "clipboard-text",
  };
  const material = { text: "对照引用", files: [...files, pasted], images: files.slice(1).map(({ path }) => ({ path })) };
  for (const type of ["turn.start", "turn.steer", "thread.queue.add"]) {
    const message = realtimeClientMessageSchema.parse({
      type,
      requestId: "fixture",
      deliveryId: "00000000-0000-4000-8000-000000000002",
      hostId: host.id,
      threadId,
      ...(type === "turn.steer" ? { expectedTurnId: turnId } : {}),
      ...material,
    });
    assert.equal(message.files.at(-1).sourceKind, "clipboard-text");
  }
  const native = await prepareNativeTurnInput(host.id, material);
  assert.deepEqual(native.slice(1), [
    { type: "image", url: `data:image/png;base64,${png.toString("base64")}` },
    { type: "localImage", path: files[2].path },
    { type: "localImage", path: files[3].path },
  ]);
  assert(native[0].text.includes("## 资料.md: /fixture/资料.md\n\n"));
  assert(native[0].text.includes(`\n# Files pasted by the user:\n\n## "pasted.txt": ${pasted.path}\n`));
  assert.match(native[0].text, /## My request:\n对照引用$/u);
  assert.deepEqual(reads.map(({ path }) => path), files.slice(1, 3).map(({ path }) => path));
  assert(reads.every(({ host }) => host.id === 1));
  const commands = [];
  const controller = {
    enqueue: (run) => run(),
    getOpenSnapshot: () => undefined,
    markActiveMainThread() {},
    client: {
      async request(method, params) {
        commands.push({ method, params });
        return method === "turn/start" ? { turn: { id: turnId } } : { turnId };
      },
    },
  };
  const attachmentService = new ThreadTurnCommandService({ withScopedSubscription: (_host, _thread, run) => run(controller) }, {});
  await attachmentService.startTurn(host, threadId, material);
  await attachmentService.steerTurn(host, threadId, { ...material, expectedTurnId: turnId });
  assert.deepEqual(commands.map(({ method }) => method), ["turn/start", "turn/steer"]);
  for (const { params } of commands) assert.deepEqual(params.input, native);
  assert.deepEqual(globalThis.nativeAcceptedFixture, [native, native]);
  assert(commands.every(({ params }) => !Object.hasOwn(params, "additionalContext")));
  globalThis.fixtureBroker.startTurn = attachmentService.startTurn.bind(attachmentService);
  globalThis.fixtureBroker.steerTurn = attachmentService.steerTurn.bind(attachmentService);
  const scope = { hostId: host.id, requestId: "fixture" };
  const manual = { approvalPolicy: "on-request", approvalsReviewer: "user" };
  const creation = realtimeClientMessageSchema.parse({ ...scope, type: "thread.start", ...manual });
  assert.equal(buildThreadStartParams(threadStartSchema.parse(creation)).approvalsReviewer, "user");
  for (const type of ["thread.delete", "thread.archive", "thread.compact.start"])
    assert.equal(realtimeClientMessageSchema.safeParse({ ...scope, threadId, type }).success, false);
  for (const references of [undefined, []]) {
    const turn = { ...scope, threadId, text: "continue", ...(references ? { references } : {}) };
    await startTurnFromRealtime(realtimeClientMessageSchema.parse({ ...turn, type: "turn.start", ...manual }));
    await steerTurnFromRealtime(realtimeClientMessageSchema.parse({ ...turn, type: "turn.steer", expectedTurnId: turnId }));
    assert.equal(commands.at(-2).params.approvalsReviewer, "user");
    assert.equal(commands.at(-1).params.approvalsReviewer, undefined);
    for (const { params } of commands.slice(-2)) {
      if (references) assert.deepEqual(params.additionalContext, {});
      else assert(!Object.hasOwn(params, "additionalContext"));
    }
  }
  console.log("PASS Gateway preserves reviewer choice and distinguishes omitted and empty context");
  console.log("PASS Gateway start and steer use the same native attachment input as replay");
  globalThis.interactionFixtureEpoch = "fixture-remote-one";
  const commandMethod = "item/commandExecution/requestApproval";
  const createdAt = new Date().toISOString();
  const remember = (id, method, details) => {
    const params = { threadId, turnId, itemId: "shared-native-item", ...details };
    const { event } = mapCodexNotification({ id, method, params, emittedAtMs: 1 });
    assert.equal(event.type, "serverRequest.requested");
    pendingServerRequests.track(host.id, threadId, { id, method, params });
    pendingServerRequests.remember({ id: 1, hostId: host.id, threadId, event, createdAt });
    return event.item;
  };
  const first = remember(10, commandMethod, { approvalId: "a" });
  const second = remember("10", commandMethod, { approvalId: "b" });
  assert.notEqual(first.id, second.id);
  assert.equal(first.params.itemId, second.params.itemId);
  remember(11, "item/fileChange/requestApproval", { reason: "fixture" });
  const mcp = remember(12, "mcpServer/elicitation/request", { turnId: null });
  assert.equal(mcp.turnId ?? null, null);
  assert.deepEqual(
    pendingServerRequests.forThread(host.id, threadId).map(({ event }) => event.requestId),
    [10, "10", 11, 12],
  );
  const unboundSnapshot = {
    thread: { id: threadId },
    history: { thread: { id: threadId, turns: [] } },
  };
  const mcpEvent = pendingServerRequests.forThread(host.id, threadId).at(-1).event;
  assert.equal(applyEventToOpenSnapshot(unboundSnapshot, mcpEvent), unboundSnapshot);

  const epoch = gatewayEventStore.epoch(host.id);
  assert(
    realtimeClientMessageSchema.safeParse({
      type: "serverRequest.respond",
      requestId: "web-response",
      hostId: host.id,
      threadId,
      serverRequestId: 10,
      eventEpoch: epoch,
      result: { decision: "accept" },
    }).success,
  );
  const wire = [];
  const client = Object.create(SharedCodexClient.prototype);
  client.connection = {
    pendingRequests: new Map([
      [10, false],
      ["10", false],
      [11, false],
    ]),
    client: { respond: (id, result) => wire.push({ id, result }) },
  };
  const service = new ThreadTurnCommandService({ getHostClient: async () => client }, {});
  const answer = (requestId, decision, eventEpoch = epoch, thread = threadId) =>
    service.respondToServerRequest(host, thread, { requestId, result: { decision }, eventEpoch });
  await assert.rejects(answer(10, "accept", "obsolete"));
  await assert.rejects(answer(10, "accept", epoch, "other-thread"));
  assert.equal(wire.length, 0);
  const concurrent = await Promise.allSettled([answer(10, "accept"), answer(10, "decline")]);
  assert.deepEqual(
    concurrent.map(({ status }) => status),
    ["fulfilled", "rejected"],
  );
  assert.deepEqual(wire, [{ id: 10, result: { decision: "accept" } }]);
  assert.equal(pendingServerRequests.forThread(host.id, threadId).length, 4);
  pendingServerRequests.resolveFromNotification(host.id, threadId, {
    method: "serverRequest/resolved",
    params: { threadId, requestId: 10 },
  });
  assert.deepEqual(
    pendingServerRequests.forThread(host.id, threadId).map(({ event }) => event.requestId),
    ["10", 11, 12],
  );
  await answer("10", "decline");
  assert.deepEqual(wire[1], { id: "10", result: { decision: "decline" } });
  globalThis.interactionFixtureEpoch = "fixture-remote-two";
  assert.deepEqual(pendingServerRequests.forThread(host.id, threadId), []);
  await assert.rejects(answer(11, "accept"));
  assert.equal(wire.length, 2);
  console.log(
    "PASS native request identity, scope, concurrent decisions and authoritative resolution",
  );
} finally {
  delete globalThis.fixtureBroker;
  await rm(work, { recursive: true, force: true });
}
