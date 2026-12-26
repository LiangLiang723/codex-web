import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright-core";
import { build, preview } from "vite";
import { verifyMaterialRecovery, verifyWorkTrack } from "./fixtures/brand-material-recovery.mjs";
import { verifyRendererParity } from "./fixtures/brand-renderer-parity.mjs";
import { browserStateFixture } from "./fixtures/browser-state.mjs";

const web = resolve(import.meta.dirname, "../../packages/web");
const target = process.env.SELFHOST_STARTUP_TEST_URL;
const anatomy = process.env.SELFHOST_STARTUP_TEST_ANATOMY;
const outDir = target ? undefined : await mkdtemp(join(tmpdir(), "codex-web-startup-"));
const cwd = "/startup-fixture";
const hostId = 1;
const project = { hostId, remotePath: cwd, name: "Startup fixture" };
const model = { id: "fixture", model: "fixture", displayName: "Fixture", isDefault: true };
const thread = {
  id: "11111111-1111-4111-8111-111111111111",
  cwd,
  name: "Startup share fixture",
  status: { type: "idle" },
  createdAt: 1,
  updatedAt: 2,
};
const petPreference = "codex-web:conversation-pet-preferences";
const historyText = "玻璃初始化期间仍可读取的会话历史";

async function fixture(page, base, saved = {}) {
  const reads = { catalog: 0, hosts: 0, settings: 0, browserState: 0, connections: 0 };
  const settings = { locale: "zh-CN", localePreference: "zh-CN", selfhostLastProject: { hostId, cwd } };
  const initialCatalog = Promise.withResolvers();
  const online = Promise.withResolvers();
  const browserState = browserStateFixture({ "zcode-locale-preference": settings.localePreference, ...saved });
  await page.route(new URL("/api/**", base).href, async (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    if (pathname === "/api/selfhost/settings" && request.method() === "GET") {
      reads.settings++;
      return route.fulfill({ json: settings });
    }
    if (pathname === "/api/selfhost/settings" && request.method() === "PATCH") {
      Object.assign(settings, request.postDataJSON());
      return route.fulfill({ json: settings });
    }
    if (pathname === "/api/selfhost/browser-state") {
      if (request.method() === "GET") reads.browserState++;
      return browserState(route);
    }
    if (pathname === "/api/selfhost/projects" && !search) {
      reads.catalog++;
      await initialCatalog.promise;
      return route.fulfill({ json: [project] });
    }
    if (pathname === "/api/hosts") reads.hosts++;
    const responses = {
      "/api/auth/login": { token: "startup-fixture" },
      "/api/auth/me": { user: { username: "fixture", avatar: null } },
      "/api/hosts": [
        {
          id: hostId,
          name: "Host fixture",
          sshHost: "fixture",
          username: null,
          port: null,
          authMode: "agent",
        },
      ],
      "/api/selfhost/projects": search.includes("organization")
        ? { items: [project], memberships: {} }
        : [project],
      "/api/threads": { data: Object.hasOwn(saved, petPreference) ? [thread] : [], nextCursor: null },
      "/api/selfhost/thread-summary": { thread },
      "/api/models": { data: [model], nextCursor: null },
      "/api/selfhost/workspace": { value: { homedir: cwd, platform: "linux" } },
      "/api/selfhost/organization": {
        value: { revision: 0, members: [], groups: [], order: [] },
      },
      "/api/selfhost/capability": { value: [] },
      "/api/selfhost/shares": {
        title: thread.name,
        sessionId: thread.id,
        history: {
          thread: {
            ...thread,
            turns: [
              {
                id: "turn",
                status: "completed",
                items: [
                  {
                    id: "answer",
                    type: "agentMessage",
                    text: "共享正文 $x^2$\n\n```mermaid\nflowchart LR\n  A --> B\n```",
                  },
                ],
              },
            ],
          },
        },
      },
    };
    return route.fulfill({ json: responses[pathname] ?? {} });
  });
  let liveSocket;
  await page.routeWebSocket("**/api/realtime", (socket) => {
    liveSocket = socket;
    socket.onMessage((value) => {
      const call = JSON.parse(value);
      const reply = (body) => socket.send(JSON.stringify({ ...body, requestId: call.requestId }));
      if (call.type === "auth.authenticate") {
        reads.connections++;
        reply({ type: "ready" });
        online.resolve();
      } else if (call.type === "project.defaults.read") {
        reply({ defaults: { model: model.id } });
      } else if (call.type === "thread.activate") {
        reply({
          type: "fixture.result",
          thread,
          history: {
            thread: {
              ...thread,
              turns: [{
                id: "fixture-turn",
                status: "completed",
                items: [{ id: "answer", type: "agentMessage", text: historyText }],
              }],
            },
          },
          lastEventId: 0,
          eventEpoch: "startup-epoch",
        });
      } else if (call.type === "ping") {
        reply({ type: "pong", nonce: call.nonce });
      } else if (call.requestId) {
        reply({ type: "fixture.result" });
      }
    });
  });
  return {
    reads,
    settings,
    initialCatalog,
    async catalogChanged() {
      await online.promise;
      liveSocket.send(JSON.stringify({ type: "config.catalog.changed" }));
    },
    disconnect: () => liveSocket.close(),
  };
}

async function verifyGlassStartup(browser, base, { direct = false, hidden = false, noExtension = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1480, height: 900 }, reducedMotion: "reduce" });
  try {
    const setup = await fixture(page, base, {
      [petPreference]: JSON.stringify({ material: "glass", renderer: "live" }),
      "codex-web:conversation-pet": String(!hidden),
    });
    setup.initialCatalog.resolve();
    await page.addInitScript((noExtension) => {
      localStorage.setItem("selfhost.auth", "startup-fixture");
      const probe = window.glassStartupProbe = { released: false, links: 0, polls: 0, extensions: 0, earlyReads: [] };
      const shaders = new WeakSet();
      const programs = new WeakSet();
      const completed = new WeakSet();
      const api = WebGL2RenderingContext.prototype;
      const { getExtension, shaderSource, attachShader, getShaderParameter, linkProgram, getProgramParameter } = api;
      api.getExtension = function (name) {
        if (name === "KHR_parallel_shader_compile") {
          probe.extensions++;
          if (noExtension) return null;
        }
        return getExtension.call(this, name);
      };
      api.shaderSource = function (shader, source) {
        if (source.includes("sampler3D volumeField")) shaders.add(shader);
        return shaderSource.call(this, shader, source);
      };
      api.attachShader = function (program, shader) {
        if (shaders.has(shader)) programs.add(program);
        return attachShader.call(this, program, shader);
      };
      api.getShaderParameter = function (shader, param) {
        if (shaders.has(shader) && param === this.COMPILE_STATUS) probe.earlyReads.push("COMPILE_STATUS");
        return getShaderParameter.call(this, shader, param);
      };
      api.linkProgram = function (program) {
        if (programs.has(program)) probe.links++;
        return linkProgram.call(this, program);
      };
      api.getProgramParameter = function (program, param) {
        if (programs.has(program)) {
          if (param === 0x91b1) {
            probe.polls++;
            if (!probe.released) return false;
            const ready = getProgramParameter.call(this, program, param);
            if (ready) completed.add(program);
            return ready;
          }
          if (param === this.LINK_STATUS && !completed.has(program)) {
            probe.earlyReads.push("LINK_STATUS");
            throw new Error("LINK_STATUS queried before glass linking completed");
          }
        }
        return getProgramParameter.call(this, program, param);
      };
    }, noExtension);
    const url = new URL("/", base);
    if (direct) url.search = new URLSearchParams({ host: String(hostId), cwd, thread: thread.id });
    assert.equal((await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 60000 })).status(), 200);
    await page.locator("#zcode-boot-screen").waitFor({ state: "detached", timeout: 60000 });
    await page.locator('html[data-codex-bot-material="glass"]').waitFor({ state: "attached" });
    await page.waitForFunction((missing) => {
      const probe = window.glassStartupProbe;
      return probe.earlyReads.length || (missing ? probe.extensions > 0 : probe.polls >= 2);
    }, noExtension, { timeout: 15000 });
    const probe = await page.evaluate(() => window.glassStartupProbe);
    assert.deepEqual(probe.earlyReads, []);
    assert.equal(probe.links, noExtension ? 0 : 1);

    const icon = page.locator("link[data-codex-bot-favicon]");
    const hasBaked = await page.locator('meta[name="codex-bot-baked"]').count();
    const fallbackIcon = hasBaked ? /(?:codex-bot-(?:light|dark)\.svg\?v=4|\/glass\/[a-f0-9]{6}\/icon\.svg)$/u
      : /^\/codex-bot-(light|dark)\.svg\?v=4$/u;
    assert.match(await icon.getAttribute("href"), fallbackIcon);
    assert.equal(await page.locator('[data-bot-live-material="glass"]').count(), 0);
    const pet = page.locator("[data-codex-pet]");
    if (direct) await page.getByText(historyText, { exact: true }).waitFor({ timeout: 15000 });
    const editor = page.getByTestId("v4-composer-input");
    await editor.click({ timeout: 15000 });
    await page.keyboard.insertText("glass startup draft");
    assert.equal(await editor.textContent(), "glass startup draft");
    if (hidden) {
      assert.equal(await pet.count(), 0);
    } else {
      await pet.waitFor();
      await pet.locator('svg[data-bot-engine="anatomy"] path[d]').first().waitFor({ state: "attached" });
    }

    if (!noExtension) {
      await page.evaluate(() => { window.glassStartupProbe.released = true; });
      await page.locator('link[data-codex-bot-favicon][href^="data:image/svg+xml"]').waitFor({ state: "attached", timeout: 20000 });
      assert.match(decodeURIComponent(await icon.getAttribute("href")), /<pattern /);
      if (!hidden) await pet.locator('[data-bot-live-material="glass"]').waitFor({ timeout: 20000 });
    } else {
      assert.equal(await page.evaluate(() => window.glassStartupProbe.links), 0);
      assert.match(await icon.getAttribute("href"), fallbackIcon);
    }
    const saved = await page.evaluate(async (key) => {
      const response = await fetch("/api/selfhost/browser-state");
      return JSON.parse((await response.json())[key]).material;
    }, petPreference);
    assert.equal(saved, "glass");
    assert.equal(await page.locator("html").getAttribute("data-codex-bot-material"), "glass");
    console.log(JSON.stringify({ glassStartup: direct ? "thread" : "home", hidden, noExtension }));
  } finally {
    await page.close();
  }
}

async function verifyBakedStartup(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1480, height: 900 }, reducedMotion: "reduce" });
  try {
    const setup = await fixture(page, base, { [petPreference]: JSON.stringify({ material: "glass" }) });
    setup.initialCatalog.resolve();
    const account = Promise.withResolvers();
    await page.route("**/api/selfhost/browser-state", async (route) => {
      if (route.request().method() === "GET") await account.promise;
      await route.fallback();
    });
    const shaders = [];
    const generatedRequests = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (/\/codex-bot-material-.*\.mjs$/u.test(path)) shaders.push(path);
      if (path === "/api/selfhost/bot-assets") generatedRequests.push(path);
    });
    await page.addInitScript(() => {
      localStorage.setItem("selfhost.auth", "startup-fixture");
      window.botWebGLCalls = 0;
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...options) {
        if (kind.startsWith("webgl")) {
          window.botWebGLCalls++;
          return null;
        }
        return getContext.call(this, kind, ...options);
      };
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    const bootMark = page.locator("#zcode-boot-screen .zcode-boot-loading__mark");
    assert.equal(await bootMark.evaluate((node) => getComputedStyle(node).opacity), "0");
    account.resolve();
    const pet = page.locator("[data-codex-pet]");
    const baked = (material) => `svg[data-bot-material="${material}"][data-bot-renderer="baked-material"]`;
    await pet.locator(baked("glass")).waitFor({ timeout: 30000 });
    const eye = pet.locator(`${baked("glass")} [data-bot-material-eye][d]`).first();
    const shadedLevels = await eye.evaluate(async (node) => {
      const id = node.getAttribute("fill").slice(5, -1);
      const image = new Image();
      image.src = document.getElementById(id).querySelector("image").getAttribute("href");
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const levels = new Set();
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] > 128) levels.add(data[index] + data[index + 1] + data[index + 2]);
      }
      return levels.size;
    });
    assert(shadedLevels > 8, "Baked eyes retain shading with no WebGL2 context");
    await page.getByTestId("task-settings-button").click();
    await page.locator('[data-settings-section-nav="conversationPet"]').click();
    const studio = page.getByTestId("conversation-pet-studio");
    await studio.locator('[data-pet-renderer-option="baked-material"][aria-pressed="true"]').waitFor();
    await studio.locator('[data-pet-material-option="fluffy"]').click();
    await studio.locator('[data-pet-shape-option="cloud"]').click();
    const preview = studio.getByTestId("bot-studio-avatar");
    await preview.locator(baked("fluffy")).waitFor();
    await studio.getByTestId("bot-studio-custom-color").fill("#9559ee");
    const frozen = preview.locator('svg[data-bot-material="fluffy"][data-bot-color="#9559ee"]');
    await frozen.waitFor();
    const reference = await frozen.innerHTML();
    for (const mode of ["live", "baked-animation", "baked-material"]) {
      await studio.locator(`[data-pet-renderer-option="${mode}"]`).click();
      await preview.locator(`svg[data-bot-renderer="${mode}"][data-bot-material="fluffy"]`).waitFor();
      assert.equal(await frozen.innerHTML(), reference, `Preset fallback drawing for ${mode}`);
    }
    await studio.getByTestId("bot-studio-custom-color").fill("#c74ef3");
    await studio.locator('[data-pet-renderer-option="baked-animation"]').click();
    await preview.locator('svg[data-bot-renderer="baked-animation"]:not([data-bot-material])').waitFor();
    assert.equal(await page.locator("canvas[data-bot-live-material]").count(), 0);
    assert(await page.evaluate(() => window.botWebGLCalls > 0));
    assert(shaders.some((path) => path.includes("-glass-")) && shaders.some((path) => path.includes("-fluffy-")));
    await page.waitForFunction(async (key) => {
      const state = await (await fetch("/api/selfhost/browser-state")).json();
      return JSON.parse(state[key]).renderer === "baked-animation";
    }, petPreference);
    await page.reload();
    await page.locator('html[data-codex-bot-renderer="baked-animation"]').waitFor({ state: "attached" });
    assert.deepEqual(generatedRequests, []);
    console.log("PASS shared offline preset fallback, custom color fallback and saved renderer preference");
  } finally {
    await page.close();
  }
}

let server;
let browser;
try {
  let base = target;
  if (!base) {
    const config = { root: web, mode: "selfhost", build: { outDir }, logLevel: "error" };
    await build(config);
    if (anatomy) {
      await promisify(execFile)(process.execPath, [resolve(import.meta.dirname, "../prepare-bot-anatomy.mjs"), anatomy, outDir]);
    }
    server = await preview({ ...config, preview: { host: "127.0.0.1", port: 0 } });
    base = server.resolvedUrls.local[0];
  }
  // 首屏静态依赖在浏览器访问前就能从发布 HTML 复核，避免抽样遗漏某个预加载。
  const response = await fetch(base);
  assert(response.ok);
  const html = await response.text();
  assert.doesNotMatch(
    html,
    /\/assets\/(Workbench|PrivateShare|SettingsPage|PreviewPane|IntlProvider|katex|mermaid|zh-CN|en-US|ja-JP|ru-RU|ko-KR|es-ES|pt-BR|hi-IN|id-ID|tr-TR)-/,
  );
  const bakedBuild = html.includes('name="codex-bot-baked"');
  if (bakedBuild) {
    // Chrome 的 GPU 栅格化会让同一静止 SVG 的抗锯齿边缘在连续截图间抖动。
    // 仅锁定像素对照用的 2D 栅格化，材质仍用真实 WebGL2，启动与交互验收沿用常规浏览器。
    const comparison = await chromium.launch({ channel: "chrome", args: ["--proxy-server=direct://", "--disable-gpu-rasterization"] });
    try {
      await verifyRendererParity(comparison, base, html);
      await verifyMaterialRecovery(comparison, base, html);
      await verifyWorkTrack(comparison, base, html);
    } finally {
      await comparison.close();
    }
  }
  browser = await chromium.launch({ channel: "chrome", args: ["--proxy-server=direct://"] });
  if (bakedBuild) await verifyBakedStartup(browser, base);
  if (html.includes('name="codex-bot-anatomy"')) {
    await verifyGlassStartup(browser, base);
    await verifyGlassStartup(browser, base, { direct: true, hidden: true });
    await verifyGlassStartup(browser, base, { direct: true, noExtension: true });
  }
  for (const width of [1480, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      locale: "zh-CN",
      isMobile: width === 390,
      hasTouch: width === 390,
    });
    try {
      const setup = await fixture(page, base);
      const assets = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/assets/")) assets.push(path);
      });
      await page.goto(base);
      const username = page.locator("input[name=username]");
      await username.fill("fixture");
      const loginMs = await page.evaluate(() => Math.round(performance.now()));
      assert.equal(setup.reads.catalog, 0);
      assert.equal(setup.reads.settings, 0);
      const workbenchDownload = Promise.withResolvers();
      await page.route("**/assets/Workbench-*.js", async (route) => {
        await workbenchDownload.promise;
        await route.continue();
      });
      try {
        const requestStart = (matches) =>
          page.waitForRequest(
            (request) => matches(new URL(request.url())) && request.method() === "GET",
            { timeout: 60000 },
          );
        const initialRequests = Promise.all([
          requestStart((url) => /\/Workbench-.*\.js$/.test(url.pathname)),
          requestStart((url) => /\/zh-CN-.*\.js$/.test(url.pathname)),
          requestStart((url) => url.pathname === "/api/selfhost/settings"),
          requestStart((url) => url.pathname === "/api/selfhost/browser-state"),
          requestStart((url) => url.pathname === "/api/hosts"),
          requestStart((url) => url.pathname === "/api/selfhost/projects" && !url.search),
        ]);
        await page.locator("input[name=password]").fill("fixture-password");
        await page.getByRole("button", { name: "登录" }).click();
        // 工作台模块与项目请求仍挂起，词典、主机和设置读取已并行开始。
        await initialRequests;
        if (width === 1480) {
          const firstCatalog = page.waitForResponse((response) => {
            const url = new URL(response.url());
            return url.pathname === "/api/selfhost/projects" && !url.search && response.ok();
          });
          await setup.catalogChanged();
          setup.initialCatalog.resolve();
          await firstCatalog;
        }
      } finally {
        workbenchDownload.resolve();
        setup.initialCatalog.resolve();
      }
      await page.waitForURL((url) => url.searchParams.get("cwd") === cwd);
      // 手机默认展示项目和会话列表，显式打开草稿才能实际使用输入框。
      if (width === 390) {
        await page.getByRole("button", { name: "新建任务", exact: true }).first().click();
      }
      await page.locator("[contenteditable=true]").first().waitFor();
      const workspaceMs = await page.evaluate(() => Math.round(performance.now()));
      // 桌面分支在模块挂起时注入目录变动。旧结果作废，手机分支复用首次读取。
      const catalogReads = width === 1480 ? 2 : 1;
      assert.deepEqual(setup.reads, {
        catalog: catalogReads,
        hosts: catalogReads,
        settings: 1,
        browserState: 1,
        connections: 1,
      });
      assert(assets.some((path) => /\/zh-CN-/.test(path)));
      assert(
        !assets.some((path) =>
          /\/(?:en-US|ja-JP|ru-RU|ko-KR|es-ES|pt-BR|hi-IN|id-ID|tr-TR|SettingsPage|PreviewPane|katex|mermaid)-/.test(path),
        ),
      );
      const refreshed = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/selfhost/projects" && !url.search && response.ok();
      });
      setup.disconnect();
      await refreshed;
      assert.equal(setup.reads.catalog, catalogReads + 1);
      if (width === 1480) {
        await page.getByRole("button", { name: "设置", exact: true }).first().click();
        await page.locator('[data-settings-section-nav="general"]').click();
        const trigger = page.getByTestId("settings-locale-select-trigger");
        const japaneseDownload = Promise.withResolvers();
        await page.route("**/assets/ja-JP-*.js", async (route) => {
          await japaneseDownload.promise;
          await route.continue();
        });
        try {
          await trigger.click();
          const japaneseStarted = page.waitForRequest((request) =>
            /\/ja-JP-.*\.js$/.test(request.url()),
          );
          await page.getByTestId("settings-locale-select-item-ja-JP").click();
          await japaneseStarted;
          assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
          await trigger.click();
          const languageSaved = page.waitForResponse((response) =>
            new URL(response.url()).pathname === "/api/selfhost/settings" &&
            response.request().method() === "PATCH" &&
            response.request().postDataJSON().localePreference === "ko-KR" &&
            response.ok(),
          );
          await page.getByTestId("settings-locale-select-item-ko-KR").click();
          await languageSaved;
          await page.locator('html[lang="ko-KR"]').waitFor({ state: "attached" });
          const japaneseResponse = page.waitForResponse(
            (response) => /\/ja-JP-.*\.js$/.test(response.url()) && response.ok(),
          );
          japaneseDownload.resolve();
          await (await japaneseResponse).finished();
          assert.equal(await page.locator("html").getAttribute("lang"), "ko-KR");
          assert.equal(setup.settings.localePreference, "ko-KR");
          assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ["selfhost.auth"]);
          assert(assets.some((path) => /\/en-US-/.test(path)));
          assert(!assets.some((path) => /\/ru-RU-/.test(path)));
        } finally {
          japaneseDownload.resolve();
        }
      }
      assets.length = 0;
      await page.goto(new URL("?share=startup-share", base).href);
      await page.getByRole("heading", { name: thread.name }).waitFor();
      await page.locator(".katex").first().waitFor();
      await page.locator("[data-mermaid-block] svg[id^=zcode-mermaid]").first().waitFor();
      assert(assets.some((path) => /\/PrivateShare-/.test(path)));
      assert(!assets.some((path) => /\/Workbench-/.test(path)));
      console.log(JSON.stringify({ width, loginMs, workspaceMs }));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
  if (outDir) await rm(outDir, { recursive: true, force: true });
}
