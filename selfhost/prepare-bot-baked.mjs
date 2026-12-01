import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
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
const { shapes, materials: bundledMaterials, bakedDurations, states } = await import(pathToFileURL(join(web, anatomy)).href);
const materials = [...new Set((process.env.CODEX_WEB_BOT_PREBAKE_MATERIALS ?? "glass,fluffy")
  .split(",").map((value) => value.trim()))];
assert(materials.every((material) => Object.hasOwn(bundledMaterials, material)), "Use glass and/or fluffy");
const resolution = Number(process.env.CODEX_WEB_BOT_PREBAKE_RESOLUTION ?? 256);
assert(Number.isInteger(resolution) && resolution >= 64 && resolution <= 512, "Use a resolution from 64 to 512");
const colors = BOT_COLOR_SWATCHES.map(([, color]) => color.slice(1));
assert(colors.includes("ffffff"), "Custom tints use the white color swatch");
const size = 80;
const framesPerSecond = 12;
const motions = Object.fromEntries(Object.entries(bakedDurations).map(([state, length], file) => {
  const duration = Math.min(length, 10000);
  const count = Math.ceil(duration * framesPerSecond / 1000);
  const recipe = states[state];
  return [state, { file, count, columns: Math.min(10, count), duration,
    next: recipe?.next, transitionAt: recipe?.holdSeconds ? recipe.holdSeconds * 1000 : duration }];
}));
const animations = { size, framesPerSecond, motions };
const started = performance.now();
const license = await readFile(new URL("../upstream/open-bot-avatar/LICENSE", import.meta.url), "utf8");
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("bot-software-materials.mjs", import.meta.url))],
  format: "esm", platform: "browser", bundle: true, minify: true, write: false,
  banner: { js: `/*\n${license.trim()}\n*/` },
});
const scratch = await mkdtemp(join(tmpdir(), "codex-web-bot-materials-"));
let baker;

function writeWebp(directory, name, url) {
  return writeFile(join(directory, name), Buffer.from(url.slice("data:image/webp;base64,".length), "base64"));
}

try {
  const materialFile = join(scratch, "materials.mjs");
  await writeFile(materialFile, outputFiles[0].contents);
  baker = await openBotBaker(web, anatomy, materialFile);
  const settings = { shapes, materials, resolution, colors, animations };
  const version = createHash("sha256").update(await botSourceFingerprint())
    .update(JSON.stringify({ anatomy, settings, chromium: baker.version, architecture: process.arch }))
    .update(outputFiles[0].contents).digest("hex").slice(0, 16);
  const assetPath = `assets/codex-bot-baked-${version}`;
  const output = join(web, assetPath);
  await mkdir(output, { recursive: true });
  for (const material of materials) {
    await Promise.all(colors.map((color) => mkdir(join(output, material, color), { recursive: true })));
    // 同一造型的色板连续绘制，复用已采样的体积高度场。
    for (const shape of shapes) {
      const bodyOnly = shape !== "sphere";
      const batch = await baker.bake("textures", { material, shape, colors, resolution, bodyOnly });
      await Promise.all(colors.map(async (color, index) => {
        const directory = join(output, material, color);
        const baked = batch[index];
        const writes = [writeWebp(directory, `${shape}.webp`, baked.body)];
        if (!bodyOnly) writes.push(
          writeWebp(directory, "eye.webp", baked.eye),
          writeWebp(directory, "surface.webp", baked.surface),
          writeFile(join(directory, "icon.svg"), baked.icon),
          writeFile(join(directory, "palette.json"), JSON.stringify({ stroke: baked.stroke })),
        );
        await Promise.all(writes);
      }));
    }
    console.log(`Baked ${material} textures for ${shapes.length} shapes and ${colors.length} colors.`);
  }
  for (const shape of shapes) {
    const directory = join(output, "animations", shape);
    await mkdir(directory, { recursive: true });
    const sheets = await baker.bake("animations", { shape, ...animations });
    assert.equal(sheets.length, Object.keys(motions).length);
    await Promise.all(sheets.map((sheet, file) => writeWebp(directory, `${file}.webp`, sheet)));
    console.log(`Baked ${sheets.length} motion sheets for ${shape}.`);
  }
  await writeFile(join(output, "manifest.json"), JSON.stringify({ version, ...settings }));
  await writeFile(indexFile, addBakedEntry(index, `${assetPath}/manifest.json`));
  console.log(`Baked bot ${version} at ${resolution}px in ${((performance.now() - started) / 1000).toFixed(1)}s.`);
} finally {
  try { await baker?.close(); } finally { await rm(scratch, { recursive: true, force: true }); }
}
