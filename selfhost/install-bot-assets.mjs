import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { botPackageEntry, botSourceFingerprint, installBotEntry } from "./bot-package-format.mjs";

const [archive, web] = process.argv.slice(2);
assert(archive && web, "Expected the Mac bot asset package and built Web directory");
const stage = await mkdtemp(join(tmpdir(), "codex-web-bot-install-"));
try {
  await promisify(execFile)("tar", ["-xzf", resolve(archive), "-C", stage]);
  const info = JSON.parse(await readFile(join(stage, "bot-package.json"), "utf8"));
  assert.equal(info.source, await botSourceFingerprint(), "Bot assets do not match this checkout. Repackage them on macOS.");
  const entry = botPackageEntry(await readFile(join(stage, "index.html"), "utf8"));
  const manifest = JSON.parse(await readFile(join(stage, entry.manifest), "utf8"));
  await access(join(stage, entry.anatomy));
  const base = join(stage, dirname(entry.manifest));
  assert.equal(manifest.shapes.length, 25);
  const motions = Object.values(manifest.animations.motions);
  assert.equal(motions.length, 81);
  for (const shape of manifest.shapes) {
    await Promise.all(motions.map(({ file }) => access(join(base, "animations", shape, `${file}.webp`))));
  }
  const indexPath = join(web, "index.html");
  const index = installBotEntry(await readFile(indexPath, "utf8"), entry);
  await Promise.all(["assets", "codex-bot-light.svg", "codex-bot-dark.svg"].map((name) =>
    cp(join(stage, name), join(web, name), { recursive: true })));
  await writeFile(indexPath, index);
} finally {
  await rm(stage, { recursive: true, force: true });
}
