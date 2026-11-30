import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);
const fixture = await mkdtemp(join(tmpdir(), "selfhost-external-activity-"));
const env = { ...process.env, CODEX_HOME: fixture, CODEX_SQLITE_HOME: fixture };
const nativeBinary = process.argv[2] ?? "codex";
const provider = createServer((request, response) => {
  request.resume();
  if (request.method !== "POST" || request.url !== "/v1/responses") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.flushHeaders();
  modelResponses.push(response);
});
const modelResponses = [];
const servers = [];

async function connect() {
  const process = spawn(nativeBinary, ["app-server"], {
    cwd: fixture,
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  servers.push(process);
  const pending = new Map();
  let stderr = "";
  let sequence = 0;
  process.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  process.stdin.on("error", () => {});
  process.on("error", (error) => {
    for (const settled of pending.values()) settled.reject(error);
  });
  process.on("exit", (code) => {
    for (const settled of pending.values())
      settled.reject(Error("App Server exited: " + code + "\n" + stderr));
  });
  createInterface({ input: process.stdout }).on("line", (line) => {
    const response = JSON.parse(line);
    const awaiting = pending.get(response.id);
    if (!awaiting) return;
    if (response.error) awaiting.reject(Error(JSON.stringify(response.error)));
    else awaiting.resolve(response.result);
  });
  const send = (method, params, id) =>
    process.stdin.write(JSON.stringify({ method, params, id }) + "\n");
  const request = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(method + " timed out\n" + stderr));
      }, 12000);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          pending.delete(id);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        },
      });
      send(method, params, id);
    });
  await request("initialize", {
    clientInfo: { name: "selfhost_external_activity_fixture", version: "1" },
  });
  send("initialized");
  return { request, process };
}

async function sample() {
  const readerUrl = new URL("../worker/thread-activity.ts", import.meta.url)
    .href;
  const program =
    "import {readExternalThreadActivity} from " +
    JSON.stringify(readerUrl) +
    "; console.log(JSON.stringify(await readExternalThreadActivity()))";
  const { stdout } = await exec(
    process.execPath,
    ["--input-type=module", "-e", program],
    { env },
  );
  const records = JSON.parse(stdout);
  assert.ok(
    Array.isArray(records),
    "The fixture needs the native paginated store, lsof and sqlite3",
  );
  return records;
}

async function waitUntil(check, message) {
  const deadline = performance.now() + 12000;
  while (performance.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  assert.fail(message);
}

try {
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  await writeFile(
    join(fixture, "config.toml"),
    [
      'model = "fixture-model"',
      'model_provider = "fixture"',
      'approval_policy = "never"',
      'sandbox_mode = "read-only"',
      "[features]",
      "plugins = false",
      "[model_providers.fixture]",
      'name = "Runtime fixture"',
      'base_url = "http://127.0.0.1:' + provider.address().port + '/v1"',
      'wire_api = "responses"',
      "request_max_retries = 0",
      "stream_max_retries = 0",
    ].join("\n"),
  );
  const writer = await connect();
  const reader = await connect();
  const { thread } = await writer.request("thread/start", { cwd: fixture });
  assert.equal(thread.historyMode, "paginated");
  const start = () =>
    writer.request("turn/start", {
      threadId: thread.id,
      input: [
        {
          type: "text",
          text: "Exercise the local model stream",
          textElements: [],
        },
      ],
    });

  const { turn } = await start();
  const active = await waitUntil(
    async () =>
      (await sample()).find(
        (item) => item.threadId === thread.id && item.turnId === turn.id,
      ),
    "Did not observe the turn in the actual native writer process",
  );
  assert.ok(active.writer);
  const nativeList = await reader.request("thread/list", {
    cwd: fixture,
    limit: 5,
  });
  assert.equal(
    nativeList.data.find((entry) => entry.id === thread.id)?.status.type,
    "notLoaded",
  );
  await writer.request("turn/interrupt", {
    threadId: thread.id,
    turnId: turn.id,
  });
  await waitUntil(
    async () => !(await sample()).some((item) => item.threadId === thread.id),
    "A loaded but interrupted conversation still shows as active",
  );

  const { turn: second } = await start();
  await waitUntil(
    async () =>
      (await sample()).some(
        (item) => item.threadId === thread.id && item.turnId === second.id,
      ),
    "A new turn in the same conversation was not picked up",
  );
  const secondResponse = await waitUntil(
    () =>
      modelResponses.findLast(
        (response) => !response.destroyed && !response.writableEnded,
      ),
    "Codex did not open a model stream for the new turn",
  );
  const responseId = "fixture-complete";
  for (const event of [
    { type: "response.created", response: { id: responseId } },
    {
      type: "response.completed",
      response: {
        id: responseId,
        usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      },
    },
  ])
    secondResponse.write("data: " + JSON.stringify(event) + "\n\n");
  secondResponse.end();
  await waitUntil(
    async () => !(await sample()).some((item) => item.threadId === thread.id),
    "A loaded but completed conversation still shows as active",
  );

  const { turn: third } = await start();
  await waitUntil(
    async () =>
      (await sample()).some(
        (item) => item.threadId === thread.id && item.turnId === third.id,
      ),
    "A third turn was not picked up before the writer exit",
  );
  writer.process.kill("SIGKILL");
  await once(writer.process, "exit");
  assert.ok(
    !(await sample()).some((item) => item.threadId === thread.id),
    "An orphaned turn cannot spin",
  );
} finally {
  for (const response of modelResponses) response.end();
  provider.closeAllConnections();
  provider.close();
  await Promise.all(
    servers.map(async (server) => {
      if (!server.pid || server.exitCode !== null || server.signalCode !== null)
        return;
      server.kill("SIGKILL");
      await once(server, "exit");
    }),
  );
  await rm(fixture, {
    recursive: true,
    force: true,
    maxRetries: 8,
    retryDelay: 100,
  });
}
console.log(
  "PASS two real Codex App Servers: external live turn, interrupt, completion and writer exit",
);
