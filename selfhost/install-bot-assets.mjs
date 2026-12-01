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
  assert(manifest.frameSizes.length > 0 && manifest.materials.length > 0 && manifest.colors.length > 0);
  await access(join(base, "frames", "poses.json"));
  for (const shape of manifest.shapes) {
    await Promise.all(manifest.frameSizes.map((size) => access(join(base, "frames", shape, `${size}.frames`))));
  }
  for (const material of manifest.materials) {
    for (const color of manifest.colors) {
      const names = [...manifest.shapes.map((shape) => shape + ".png"), "eye.png", "surface.png", "palette.json", "icon.svg"];
      await Promise.all(names.map((name) => access(join(base, material, color, name))));
    }
  }
  const indexPath = join(web, "index.html");
  const index = installBotEntry(await readFile(indexPath, "utf8"), entry);
  await Promise.all(["assets", "codex-bot-light.svg", "codex-bot-dark.svg"].map((name) =>
    cp(join(stage, name), join(web, name), { recursive: true })));
  await writeFile(indexPath, index);
} finally {
  await rm(stage, { recursive: true, force: true });
}
