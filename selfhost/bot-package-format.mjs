import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

const dir = new URL("./", import.meta.url);
const anatomyPath = /^assets\/codex-bot-anatomy-[a-f0-9]{12}\.mjs$/u;
const manifestPath = /^assets\/codex-bot-baked-[a-f0-9]{16}\/manifest\.json$/u;

export async function botSourceFingerprint() {
  const names = (await readdir(dir)).filter((name) => /^(?:bot-|prepare-bot-).+\.mjs$/u.test(name));
  names.push("install-bot-assets.mjs", "package-bot-assets.mjs", "upstreams.lock.json", "../packages/ui/src/brand/contract.ts");
  for (const name of ["materials/context.ts", "glass/renderer.ts", "glass/shaders.ts", "fluffy/renderer.ts", "fluffy/shaders.ts"]) {
    names.push("../upstream/open-bot-avatar/src/dom/" + name);
  }
  const hash = createHash("sha256");
  for (const name of names.sort()) {
    hash.update(name).update("\0").update(await readFile(new URL(name, dir))).update("\0");
  }
  return hash.digest("hex");
}

export function botPackageEntry(html) {
  const anatomy = html.match(/name="codex-bot-anatomy" content="([^"]+)"/u)?.[1];
  const manifest = html.match(/name="codex-bot-baked" content="([^"]+)"/u)?.[1];
  assert.match(anatomy ?? "", anatomyPath, "Missing Anatomy module in the bot package");
  assert.match(manifest ?? "", manifestPath, "Missing baked manifest in the bot package");
  return { anatomy, manifest };
}

export function addBakedEntry(html, manifest) {
  assert.match(manifest, manifestPath);
  assert(html.includes("<head>") && !html.includes('name="codex-bot-baked"'));
  // 等账号外观恢复并完成图片解码，避免启动时先画出纯色桌宠。
  return html.replace("<head>", `<head>
    <meta name="codex-bot-baked" content="${manifest}">
    <style>
      html:not([data-codex-bot-material]) .zcode-boot-loading__mark { opacity: 0; }
      html[data-codex-bot-material]:not([data-codex-bot-material="flat"])
        #zcode-boot-screen .zcode-boot-loading__logo { visibility: hidden; }
      html[data-codex-bot-material]:not([data-codex-bot-material="flat"]):not([data-codex-bot-anatomy-unavailable])
        [data-codex-bot]:not([data-bot-engine="anatomy"]) { opacity: 0; }
    </style>`);
}

export function installBotEntry(html, { anatomy, manifest }) {
  assert.match(anatomy, anatomyPath);
  assert(html.includes("</body>") && !html.includes('name="codex-bot-anatomy"'));
  return addBakedEntry(html, manifest)
    .replace("<head>", `<head>\n    <meta name="codex-bot-anatomy" content="${anatomy}">`)
    .replace("</body>", `  <script type="module" async src="/${anatomy}"></script>\n  </body>`);
}
