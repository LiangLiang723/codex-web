import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const [oldUrl, targetUrl, directory, scenario = "normal"] = process.argv.slice(2);
assert(oldUrl && targetUrl && directory, "Expected the pre-bake e9bc2abb Web URL, candidate Web URL and capture directory");
assert(["normal", "restore"].includes(scenario));
const modes = ["baseline", "live", "baked-material", "baked-animation"];
const size = 144;
const frameCount = 601;
const output = resolve(directory);
await mkdir(output, { recursive: true });

async function metadata(base, baked) {
  const res = await fetch(base);
  assert(res.ok);
  const html = await res.text();
  const tags = html.match(/<meta name="codex-bot-(?:baked|anatomy)" content="[^"]+">/gu) ?? [];
  assert.equal(tags.length, baked ? 2 : 1);
  const path = html.match(/name="codex-bot-anatomy" content="([^"]+)"/u)[1];
  const player = await fetch(new URL(path, base));
  assert(player.ok);
  const sha256 = createHash("sha256").update(Buffer.from(await player.arrayBuffer())).digest("hex");
  assert(path.includes(sha256.slice(0, 12)));
  return { tags: tags.join("\n"), path, sha256 };
}

const [old, target] = await Promise.all([metadata(oldUrl, false), metadata(targetUrl, true)]);
// 独立检出 e9bc2abb 并用仓库锁定的依赖构建，避免误拿同一个新版作两边的基准。
assert.equal(old.sha256, "fd8ec0c395d8884259089a00f543e2d9968ba083a26bee0ce7ed14b8179d0463", "Unexpected pre-bake reference player");
const browser = await chromium.launch({ channel: "chrome", args: ["--proxy-server=direct://", "--disable-gpu-rasterization"] });
const report = { baselineCommit: "e9bc2abb12992a1a5806e5739c8665198c233e29", baseline: old.sha256, candidate: target.sha256, clip: "Rotation_B", size, scenario, fps: 60, captures: {} };

async function measureScreenshot({ encoded, size }) {
  const image = new Image();
  image.src = "data:image/png;base64," + encoded;
  await image.decode();
  const canvas = window.turnReadback ??= document.createElement("canvas");
  if (canvas.width !== image.width) { canvas.width = image.width; canvas.height = image.height; }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, size);
  const differences = [0, 0, 0];
  let light = 0;
  // 取身体下方固定区域。拍完还要用旧版整段可见眼形的并集检查取样区域。
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * canvas.width + x);
      for (let mode = 0; mode < 3; mode++) {
        const j = i + (mode + 1) * size * 4;
        if (data[i] !== data[j] || data[i + 1] !== data[j + 1] || data[i + 2] !== data[j + 2] || data[i + 3] !== data[j + 3]) differences[mode]++;
      }
      if (x >= 61 && x < 83 && y >= 91 && y < 103) light += .2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2];
    }
  }
  return { differences, bodyLuma: light / (22 * 12) };
}

async function capture(material) {
  const dest = join(output, material);
  await mkdir(dest, { recursive: true });
  const page = await browser.newPage({ viewport: { width: modes.length * size, height: size }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
  try {
    const board = new URL("/__turn_board", targetUrl).href;
    await page.route("**/__turn_actor?*", (route) => {
      const mode = new URL(route.request().url()).searchParams.get("mode");
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><html data-codex-bot-material="${material}" data-codex-bot-renderer="${mode}" style="--codex-bot-color:#9559ee">
        <head>${(mode === "baseline" ? old : target).tags}<style>*{margin:0}body{background:#24242a;color:#9559ee}svg{display:block}</style></head>
        <body><svg data-codex-bot="idle" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g id="host"></g></svg></body></html>` });
    });
    const columns = modes.map((mode) => {
      const url = new URL("/__turn_actor", mode === "baseline" ? oldUrl : targetUrl);
      url.searchParams.set("mode", mode);
      return `<iframe name="${mode}" src="${url.href}"></iframe>`;
    }).join("");
    await page.route(board, (route) => route.fulfill({ contentType: "text/html", body:
      `<!doctype html><style>*{margin:0}body{display:flex}iframe{border:0;width:${size}px;height:${size}px}</style>${columns}` }));
    await page.goto(board);
    const actors = modes.map((name) => page.frame({ name }));
    for (const actor of actors) {
      await actor.evaluate(async ({ size, material }) => {
        const source = document.querySelector('meta[name="codex-bot-anatomy"]').content;
        const views = new WeakSet();
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
          const ctx = get.call(this, kind, ...options);
          if (kind === "webgl2" && ctx) window.materialContext = ctx;
          return ctx;
        };
        const gl = WebGL2RenderingContext.prototype;
        const lookup = gl.getUniformLocation, set = gl.uniformMatrix3fv;
        gl.getUniformLocation = function (program, name) {
          const loc = lookup.call(this, program, name);
          if (name === "view" && loc) views.add(loc);
          return loc;
        };
        gl.uniformMatrix3fv = function (loc, transpose, value, ...rest) {
          if (views.has(loc)) window.turnMatrix = Array.from(value);
          return set.call(this, loc, transpose, value, ...rest);
        };
        const { createBot } = await import(new URL(source, location.origin + "/"));
        window.player = createBot(document.querySelector("#host"), {
          size, state: "clip:Rotation_B", shape: "sphere", seed: "turn-reference", firstPhase: 0, frozenAt: 0,
          reducedMotion: false, follow: false, theme: { cutout: true, inkPaint: "currentColor", spotPaint: "currentColor" },
        });
        await player.ready;
        if (player.debugFrame()?.duration !== 10) throw new Error("Unexpected reference clip");
        // 工作行与桌宠在同一文档共用 GPU 画布。交错不同尺寸和朝向的绘制。
        const peerHost = document.createElement("div");
        peerHost.style.cssText = "position:absolute;left:160px;top:0;width:20px;height:20px";
        document.body.append(peerHost);
        const peer = createBot(peerHost, { size: 20, state: "working", firstPhase: 0, frozenAt: 0 });
        await peer.ready;
        window.eyeMask = document.createElement("canvas");
        eyeMask.width = eyeMask.height = size;
        window.takeTurnFrame = (index) => {
          // 通过原版 step 推进同一个实例，照相和磁盘写入的耗时不进入播放头。
          if (index % 2) peer.step(1);
          player.step(index ? 1 : 0);
          const matrix = window.turnMatrix;
          if (!(index % 2)) peer.step(1);
          const mode = document.documentElement.dataset.codexBotRenderer;
          if (mode !== "baseline" && player.el.dataset.botRenderer !== mode) throw new Error("Incorrect renderer selection");
          const live = player.el.querySelector("canvas[data-bot-live-material]");
          if (live?.dataset.botLiveMaterial !== material || getComputedStyle(live.parentNode).display === "none") {
            throw new Error(`Missing visible ${material} volume on frame ${index}`);
          }
          const ctx = eyeMask.getContext("2d");
          for (const path of player.el.querySelectorAll("[data-bot-material-eye][d]")) {
            const d = new Path2D(path.getAttribute("d"));
            ctx.setTransform(path.getScreenCTM());
            ctx.fill(d);
            ctx.lineWidth = 4;
            ctx.stroke(d);
          }
          return { time: player.debugFrame().time, matrix, geometry: player.el.dataset.botFrameSource ?? "legacy" };
        };
      }, { size, material });
      await actor.waitForFunction((material) => window.player.el.querySelector("canvas[data-bot-live-material]")?.dataset.botLiveMaterial === material, material, { timeout: 30000 });
    }
    if (scenario === "restore") {
      for (const actor of actors.slice(1)) {
        await actor.evaluate(async () => {
          const gl = window.materialContext;
          const ext = gl.getExtension("WEBGL_lose_context");
          const event = (name) => new Promise((resolve) => gl.canvas.addEventListener(name, resolve, { once: true }));
          const lost = event("webglcontextlost");
          ext.loseContext();
          await lost;
          document.documentElement.style.setProperty("--codex-bot-color", "#3289ff");
          await new Promise(requestAnimationFrame);
          document.documentElement.style.setProperty("--codex-bot-color", "#9559ee");
          await new Promise(requestAnimationFrame);
          const restored = event("webglcontextrestored");
          ext.restoreContext();
          await restored;
        });
        await actor.waitForFunction((kind) => player.el.querySelector("canvas[data-bot-live-material]")?.dataset.botLiveMaterial === kind, material, { timeout: 15000 });
      }
    }
    const frames = [];
    for (let n = 0; n < frameCount; n++) {
      const states = await Promise.all(actors.map((actor) => actor.evaluate((n) => window.takeTurnFrame(n), n)));
      const reference = states[0];
      assert.equal(reference.matrix?.length, 9);
      const expectedTime = n === frameCount - 1 ? 0 : n / 60;
      assert(Math.abs(reference.time - expectedTime) < 1e-7, `Skipped reference time at frame ${n}`);
      for (const other of states.slice(1)) {
        assert.equal(other.time, reference.time, `Playback time in frame ${n}`);
        assert.deepEqual(other.matrix, reference.matrix, `Lighting view in frame ${n}`);
      }
      const file = String(n).padStart(3, "0") + ".png";
      const screen = await page.screenshot({ path: join(dest, file) });
      const pixels = await page.evaluate(measureScreenshot, { size, encoded: screen.toString("base64") });
      frames.push({ n, time: reference.time, view: reference.matrix, geometry: states.map((state) => state.geometry), file, ...pixels });
    }
    const mask = await actors[0].evaluate(() => window.eyeMask.toDataURL("image/png").split(",")[1]);
    await writeFile(join(dest, "eyes.png"), Buffer.from(mask, "base64"));
    await writeFile(join(dest, "frames.json"), JSON.stringify(frames));
    const eyeFree = await actors[0].evaluate(() => {
      const data = eyeMask.getContext("2d").getImageData(61, 91, 22, 12).data;
      return data.every((v, i) => i % 4 !== 3 || v === 0);
    });
    assert(eyeFree, "Eyes must be excluded from the body-light measurement over the entire turn");
    const luma = frames.map((f) => f.bodyLuma);
    const mismatches = frames.filter((frame) => frame.differences.some(Boolean));
    assert(Math.max(...luma) - Math.min(...luma) > 10, "Reference body lighting must vary with rotation");
    assert.equal(mismatches.length, 0, `${material} mismatch, first frame: ${JSON.stringify(mismatches[0])}`);
    report.captures[material] = { frames: frames.length, differingFrames: 0, bodyLumaRange: [Math.min(...luma), Math.max(...luma)] };
    console.log(`Captured ${frames.length} four-way ${material} frames at 1/60s.`);
  } finally { await page.close(); }
}

try {
  for (const material of ["glass", "fluffy"]) await capture(material);
  await writeFile(join(output, "capture.json"), JSON.stringify(report, null, 2));
} finally { await browser.close(); }
