import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { botSourceFingerprint } from "./bot-package-format.mjs";

const [reference, destination = fileURLToPath(new URL(".bot-assets.tgz", import.meta.url))] = process.argv.slice(2);
assert(process.platform === "darwin" && reference, "Run on macOS with the pinned Anatomy checkout");
const archive = resolve(destination);
const stage = await mkdtemp(join(tmpdir(), "codex-web-bot-package-"));
const run = promisify(execFile);
let pending;
try {
  const source = await botSourceFingerprint();
  await mkdir(join(stage, "assets"));
  await writeFile(join(stage, "index.html"), "<!doctype html><html><head></head><body></body></html>\n");
  for (const [script, ...args] of [["prepare-bot-anatomy.mjs", resolve(reference), stage, join(stage, "frames")], ["prepare-bot-baked.mjs", stage]]) {
    const child = run(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args]);
    child.child.stdout.pipe(process.stdout, { end: false });
    child.child.stderr.pipe(process.stderr, { end: false });
    await child;
  }
  assert.equal(await botSourceFingerprint(), source, "Bot source changed while packaging. Rebuild the assets.");
  await writeFile(join(stage, "bot-package.json"), JSON.stringify({ source }));
  await mkdir(dirname(archive), { recursive: true });
  pending = await mkdtemp(join(dirname(archive), ".bot-pack-"));
  const temp = join(pending, "assets.tgz");
  await run("tar", ["-czf", temp, "-C", stage, "."], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  await rename(temp, archive);
  console.log(archive);
} finally {
  await rm(stage, { recursive: true, force: true });
  if (pending) await rm(pending, { recursive: true, force: true });
}
