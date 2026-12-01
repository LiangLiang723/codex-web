import assert from "node:assert/strict";

export async function verifyMaterialRecovery(browser, base, html) {
  const tags = html.match(/<meta name="codex-bot-(?:baked|anatomy)" content="[^"]+">/gu).join("");
  for (const kind of ["fluffy", "glass"]) {
    for (const fault of ["context-loss", "first-context", "palette-read", "module-request"]) {
      const page = await browser.newPage();
      try {
        const url = new URL("/__material_recovery", base).href;
        await page.route(url, (route) => route.fulfill({ contentType: "text/html", body:
          `<!doctype html><html><head>${tags}</head><body><svg data-codex-bot width="144" height="144" viewBox="0 0 144 144"><g id="host"/></svg></body></html>` }));
        let failedModule = false;
        if (fault === "module-request") await page.route(`**/codex-bot-material-${kind}-*.mjs*`, (route) => {
          if (failedModule) return route.continue();
          failedModule = true;
          return route.abort();
        });
        await page.goto(url);
        await page.evaluate(async ({ kind, fault }) => {
          window.turnEvents = [];
          window.allowContext = fault !== "first-context";
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            if (type === "webgl2" && !window.allowContext) { turnEvents.push("refused"); return null; }
            const gl = original.call(this, type, ...args);
            if (type === "webgl2" && gl && !window.materialGL) {
              window.materialGL = gl;
              for (const event of ["webglcontextlost", "webglcontextrestored"]) {
                this.addEventListener(event, () => turnEvents.push(event));
              }
            }
            return gl;
          };
          if (fault === "palette-read") {
            const read = CanvasRenderingContext2D.prototype.getImageData;
            CanvasRenderingContext2D.prototype.getImageData = function (...args) {
              if (this.canvas.width === 160 && args[2] === 160) {
                turnEvents.push("refused");
                throw new DOMException("Test palette readback failure");
              }
              return read.apply(this, args);
            };
          }
          const root = document.documentElement;
          root.dataset.codexBotRenderer = "baked-material";
          root.dataset.codexBotMaterial = kind;
          root.style.setProperty("--codex-bot-color", "#9559ee");
          const api = await import("/" + document.querySelector('meta[name="codex-bot-anatomy"]').content);
          window.player = api.createBot(document.querySelector("#host"), {
            size: 144, state: "clip:Rotation_B", firstPhase: 0, frozenAt: 0,
            theme: { cutout: true, inkPaint: "currentColor", spotPaint: "currentColor" },
          });
          await player.ready;
        }, { kind, fault });
        const volume = page.locator(`canvas[data-bot-live-material="${kind}"]`);
        if (fault === "context-loss") {
          await volume.waitFor();
          const originalTime = await page.evaluate(() => {
            player.step(77);
            window.originalPetSvg = player.el;
            return player.debugFrame().time;
          });
          await page.evaluate(() => { window.loss = materialGL.getExtension("WEBGL_lose_context"); loss.loseContext(); });
          await page.waitForFunction(() => turnEvents.includes("webglcontextlost"));
          await page.evaluate(() => { document.documentElement.style.setProperty("--codex-bot-color", "#3289ff"); });
          await page.locator('svg[data-bot-color="#3289ff"]').waitFor();
          await volume.waitFor({ state: "hidden" });
          await page.evaluate(() => loss.restoreContext());
          await page.waitForFunction(() => turnEvents.includes("webglcontextrestored"));
          await volume.waitFor();
          assert(await page.evaluate((time) => player.el === originalPetSvg && player.debugFrame().time === time, originalTime));
        } else if (fault === "module-request") {
          await page.waitForLoadState("networkidle");
          assert(failedModule);
          await page.evaluate(() => window.dispatchEvent(new Event("online")));
        } else {
          await page.waitForFunction(() => turnEvents.includes("refused"));
          if (fault === "first-context") await page.evaluate(() => {
            window.allowContext = true;
            window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
          });
        }
        for (const mode of ["baked-material", "live", "baked-animation"]) {
          await page.evaluate((value) => { document.documentElement.dataset.codexBotRenderer = value; }, mode);
          await volume.waitFor({ timeout: 12000 });
          const changed = await volume.evaluate((canvas) => {
            const ctx = canvas.getContext("2d");
            const sample = () => ctx.getImageData(62, 88, 16, 10).data;
            const before = sample();
            player.step(24);
            return sample().some((value, i) => value !== before[i]);
          });
          assert(changed, `${kind} / ${fault} / ${mode} must relight the body away from the eyes`);
        }
      } finally { await page.close(); }
    }
  }
  console.log("PASS both materials resume native lighting after context loss, cold creation, failed palette read and interrupted module download");
}

export async function verifyWorkTrack(browser, base, html) {
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  try {
    const tags = html.match(/<meta name="codex-bot-(?:baked|anatomy)" content="[^"]+">/gu).join("");
    const url = new URL("/__work_track", base).href;
    await page.route(url, (route) => route.fulfill({ contentType: "text/html", body:
      `<!doctype html><html><head>${tags}</head><body><div id="a"></div><div id="b"></div></body></html>` }));
    await page.goto(url);
    const result = await page.evaluate(async () => {
      const api = await import("/" + document.querySelector('meta[name="codex-bot-anatomy"]').content);
      const callbacks = new Map();
      let now = 1000, handle = 0;
      window.requestAnimationFrame = (fn) => { callbacks.set(++handle, fn); return handle; };
      window.cancelAnimationFrame = (id) => callbacks.delete(id);
      Object.defineProperty(performance, "now", { configurable: true, value: () => now });
      const options = { size: 144, state: "working", firstPhase: 0, seed: "same-work", maxFps: 60 };
      const control = api.createBot(document.querySelector("#a"), options);
      const active = api.createBot(document.querySelector("#b"), options);
      await Promise.all([control.ready, active.ready]);
      const changes = ["running", "working", "coding", "reading", "computing", "controlling"];
      const clips = new Set();
      try {
        for (let tick = 1; tick <= 1080; tick++) {
          if (tick % 72 === 0) active.setState(changes[(tick / 72 - 1) % changes.length]);
          now += 1000 / 60;
          const due = [...callbacks.values()]; callbacks.clear();
          for (const fn of due) fn(now);
          const a = control.debugFrame(), b = active.debugFrame();
          clips.add(a.clip);
          if (tick === 180 && Math.abs(a.time - 3) > 1 / 60) throw new Error("Reference playback must advance at 1x");
          if (a.clip !== b.clip || a.time !== b.time || a.duration !== b.duration) return { tick, a, b };
        }
        if (clips.size < 2) throw new Error("Expected at least one natural clip transition");
        active.setState("blocked");
        return active.debugFrame().state;
      } finally { control.destroy(); active.destroy(); }
    });
    assert.equal(result, "blocked", `Work playback diverged: ${JSON.stringify(result)}`);
    console.log("PASS 1080 native work frames at original speed across long tool updates, work loops and immediate approval");
  } finally { await page.close(); }
}
