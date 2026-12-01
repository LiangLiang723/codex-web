import assert from "node:assert/strict";

const modes = ["live", "baked-material", "baked-animation"];

async function openPlayerPage(browser, base, html) {
  const page = await browser.newPage({ viewport: { width: 480, height: 320 }, deviceScaleFactor: 1 });
  const metadata = html.match(/<meta name="codex-bot-(?:anatomy|baked)" content="[^"]+">/gu);
  assert.equal(metadata?.length, 2);
  const url = new URL("/__pet-renderer-comparison", base).href;
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body:
    '<!doctype html><html class="dark"><head>' + metadata.join("") +
    '</head><body style="background:#25252b;color:#9559ee"><div data-codex-bot id="pet" style="width:144px;height:144px"></div></body></html>' }));
  await page.goto(url);
  await page.evaluate(async () => {
    window.profile = await import("/" + document.querySelector('meta[name="codex-bot-anatomy"]').content);
    window.options = {
      state: "clip:Idle_A", shape: "sphere", size: 144, maxFps: 60, firstPhase: 0, seed: "comparison",
      theme: { inkPaint: "currentColor", spotPaint: "currentColor", cutout: true },
    };
  });
  return page;
}

export async function verifyRendererParity(browser, base, html) {
  const page = await openPlayerPage(browser, base, html);
  try {
    const pet = page.locator("#pet");
    for (const [material, color, shape] of [["glass", "#9559ee", "sphere"], ["fluffy", "#c74ef3", "cloud"]]) {
      await page.evaluate(async ({ material, color, shape }) => {
        window.player?.destroy();
        const root = document.documentElement;
        root.dataset.codexBotMaterial = material;
        root.dataset.codexBotRenderer = "live";
        root.style.setProperty("--codex-bot-color", color);
        window.player = window.profile.createBot(document.querySelector("#pet"), { ...window.options, shape, frozenAt: 0 });
        await window.player.ready;
        window.originalElement = window.player.el;
      }, { material, color, shape });
      for (const [step, state] of [[0], [30], [13], [3, "progress"], [19, "writing"]]) {
        if (step) await page.evaluate(({ step, state }) => {
          if (state) window.player.setState(state);
          window.player.step(step);
        }, { step, state });
        let reference;
        for (const mode of modes) {
          await page.evaluate((mode) => { document.documentElement.dataset.codexBotRenderer = mode; }, mode);
          await pet.locator(`svg[data-bot-renderer="${mode}"] canvas[data-bot-live-material="${material}"]`).waitFor({ state: "attached" });
          assert(await page.evaluate(() => window.player.el === window.originalElement), "Mode changes preserve the mounted player");
          if (mode === "baked-animation" && step === 0) {
            await pet.locator('svg[data-bot-frame-source="baked"]').waitFor();
          }
          const pixels = await pet.screenshot();
          if (reference) assert(pixels.equals(reference), `${material} / ${mode} / step ${step} must match the original image`);
          else reference = pixels;
        }
      }
    }
    // 模拟打包机和客户端得到不同材质像素，检查本机原版着色确实接管。
    const mismatch = await openPlayerPage(browser, base, html);
    try {
      let substituted = 0;
      await mismatch.route("**/glass/9559ee/surface.png", async (route) => {
        const url = new URL("eye.png", route.request().url());
        const response = await route.fetch({ url: url.href });
        substituted++;
        await route.fulfill({ response });
      });
      await mismatch.evaluate(async () => {
        const root = document.documentElement;
        root.dataset.codexBotMaterial = "glass";
        root.style.setProperty("--codex-bot-color", "#9559ee");
        window.player = window.profile.createBot(document.querySelector("#pet"), { ...window.options, frozenAt: 0 });
        await window.player.ready;
      });
      await mismatch.waitForLoadState("networkidle");
      await mismatch.locator('svg[data-bot-renderer="baked-material"] canvas[data-bot-live-material="glass"]').waitFor();
      assert(substituted > 0);
      assert(await mismatch.locator("#pet").evaluate((host) => {
        const eye = host.querySelector("[data-bot-material-eye][d]");
        const pattern = document.getElementById(eye.getAttribute("fill").slice(5, -1));
        return pattern.querySelector("image").getAttribute("href").startsWith("data:image/png");
      }), "Different packed pixels must use the original local palette");
    } finally {
      await mismatch.close();
    }
    const offline = await openPlayerPage(browser, base, html);
    try {
      await offline.evaluate(async () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.startsWith("webgl") ? null : get.call(this, type, ...args);
        };
        const root = document.documentElement;
        root.style.setProperty("--codex-bot-color", "#9559ee");
        root.dataset.codexBotMaterial = "glass";
        window.player = window.profile.createBot(document.querySelector("#pet"), { ...window.options, frozenAt: 0 });
        await window.player.ready;
      });
      const mark = offline.locator("#pet");
      let original;
      for (const mode of modes) {
        await offline.evaluate((value) => { document.documentElement.dataset.codexBotRenderer = value; }, mode);
        await mark.locator(`svg[data-bot-renderer="${mode}"][data-bot-material="glass"]`).waitFor();
        const shot = await mark.screenshot();
        if (original) assert(shot.equals(original), `Offline pixels in ${mode}`);
        else original = shot;
      }
    } finally {
      await offline.close();
    }
    // 使用可控的显示时钟，同一批指针、点击和状态事件在三条绘制路径中逐帧比较。
    await page.evaluate(() => {
      window.player.destroy();
      document.documentElement.dataset.codexBotMaterial = "flat";
    });
    let reference;
    for (const mode of [...modes, "switch"]) {
      await page.evaluate((mode) => { document.documentElement.dataset.codexBotRenderer = mode; }, mode === "switch" ? "live" : mode);
      const frames = await page.evaluate(async (scenario) => {
        const host = document.querySelector("#pet");
        const originalRequest = window.requestAnimationFrame, originalCancel = window.cancelAnimationFrame;
        const callbacks = new Map();
        let now = 1000, id = 0;
        window.requestAnimationFrame = (fn) => { callbacks.set(++id, fn); return id; };
        window.cancelAnimationFrame = (key) => callbacks.delete(key);
        Object.defineProperty(performance, "now", { configurable: true, value: () => now });
        const player = window.profile.createBot(host, { ...window.options, follow: true });
        try {
          await player.ready;
          const frames = [];
          for (let step = 1; step <= 100; step++) {
            if (scenario === "switch" && (step === 17 || step === 48)) {
              document.documentElement.dataset.codexBotRenderer = step === 17 ? "baked-animation" : "baked-material";
              await Promise.resolve();
            }
            if (step === 15) window.dispatchEvent(new PointerEvent("pointermove", { clientX: 115, clientY: 40 }));
            if (step === 32) player.poke("bounce");
            if (step === 46) player.blink();
            if (step === 61) player.setState("thinking");
            now += 1000 / 60;
            const pending = [...callbacks.values()];
            callbacks.clear();
            for (const fn of pending) fn(now);
            const frame = player.debugFrame();
            frames.push([frame.state, frame.clip, frame.time,
              [...player.el.querySelectorAll("path[d]")].map((p) => p.getAttribute("d")).join("|")]);
          }
          return frames;
        } finally {
          player.destroy();
          window.requestAnimationFrame = originalRequest;
          window.cancelAnimationFrame = originalCancel;
          delete performance.now;
        }
      }, mode);
      if (reference) {
        for (const [i, frame] of frames.entries()) {
          assert(frame.every((item, field) => item === reference[i][field]), `Native frame ${i} in ${mode}`);
        }
      } else {
        assert(new Set(frames.slice(0, 60).map((frame) => frame[2])).size >= 55);
        assert(new Set(frames.map((frame) => frame[3])).size > 40);
        reference = frames;
      }
    }
    console.log("PASS original material pixels, native frame cadence, pointer, blink, poke and state transitions in all renderer modes");
  } finally {
    await page.close();
  }
}
