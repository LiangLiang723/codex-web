import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { frameSizes } from "./prepare-bot-frames.mjs";
import { BOT_COLOR_SWATCHES } from "../packages/ui/src/brand/contract.ts";
import { openBotBaker } from "./bot-bake-browser.mjs";
import { addBakedEntry, botSourceFingerprint } from "./bot-package-format.mjs";

const [webArg] = process.argv.slice(2);
assert(process.platform === "darwin" && webArg, "Expected a prepared Web directory on macOS");
const web = resolve(webArg);
const indexFile = join(web, "index.html");
const index = await readFile(indexFile, "utf8");
const anatomy = index.match(/<meta name="codex-bot-anatomy" content="(assets\/codex-bot-anatomy-[a-f0-9]{12}\.mjs)">/u)?.[1];
assert(anatomy && !index.includes('name="codex-bot-baked"'), "Prepare Anatomy before baking resources");
const { shapes, materials: bundledMaterials } = await import(pathToFileURL(join(web, anatomy)).href);
const materials = [...new Set((process.env.CODEX_WEB_BOT_PREBAKE_MATERIALS ?? "glass,fluffy")
  .split(",").map((value) => value.trim()))];
assert(materials.every((material) => Object.hasOwn(bundledMaterials, material)), "Use glass and/or fluffy");
const resolution = Number(process.env.CODEX_WEB_BOT_PREBAKE_RESOLUTION ?? 160);
assert(Number.isInteger(resolution) && resolution >= 64 && resolution <= 512, "Use a resolution from 64 to 512");
const colors = BOT_COLOR_SWATCHES.map(([, color]) => color.slice(1));
assert(colors.includes("ffffff") && colors.includes("161616"), "Both theme colors must be bundled");
const started = performance.now();
const baker = await openBotBaker(web, anatomy, bundledMaterials);
function writePng(directory, name, url) {
  const prefix = "data:image/png;base64,";
  assert(url.startsWith(prefix), "Original material did not produce a lossless PNG");
  return writeFile(join(directory, name), Buffer.from(url.slice(prefix.length), "base64"));
}
try {
  const settings = { shapes, materials, resolution, colors, frameSizes };
  const version = createHash("sha256").update(await botSourceFingerprint())
    .update(JSON.stringify({ anatomy, settings, chromium: baker.version, architecture: process.arch }))
    .digest("hex").slice(0, 16);
  const assetPath = `assets/codex-bot-baked-${version}`;
  const output = join(web, assetPath);
  await mkdir(output, { recursive: true });
  for (const material of materials) {
    await Promise.all(colors.map((color) => mkdir(join(output, material, color), { recursive: true })));
    // 同一造型的色板连续绘制，复用原版渲染器的体积和网格。
    for (const shape of shapes) {
      const bodyOnly = shape !== "sphere";
      const batch = await baker.bake("textures", { material, shape, colors, resolution, bodyOnly });
      await Promise.all(colors.map(async (color, index) => {
        const directory = join(output, material, color);
        const baked = batch[index];
        const writes = [writePng(directory, `${shape}.png`, baked.body)];
        if (!bodyOnly) writes.push(
          writePng(directory, "eye.png", baked.eye),
          writePng(directory, "surface.png", baked.surface),
          writeFile(join(directory, "icon.svg"), baked.icon),
          writeFile(join(directory, "palette.json"), JSON.stringify({ stroke: baked.stroke })),
        );
        await Promise.all(writes);
      }));
    }
    console.log(`Baked ${material} textures for ${shapes.length} shapes and ${colors.length} colors.`);
  }
  await rename(join(web, "frames"), join(output, "frames"));
  await writeFile(join(output, "manifest.json"), JSON.stringify({ version, ...settings }));
  await writeFile(indexFile, addBakedEntry(index, `${assetPath}/manifest.json`));
  console.log(`Baked bot ${version} at ${resolution}px in ${((performance.now() - started) / 1000).toFixed(1)}s.`);
} finally {
  await baker.close();
}
