import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { verifyPreviewCadence, withPetRoll } from "./brand-cadence.mjs";
import { waitForBrowserStateWrite } from "./browser-state.mjs";
import { verifyMaterialOptions, verifyPaintedBots, verifySavedMaterial } from "./brand-materials.mjs";

export function describeBrandState(page) {
  return page.locator("[data-codex-pet], [data-codex-pet-anchor]").evaluateAll((nodes) =>
    nodes.map((node) => ({
      anchor: node.dataset.codexPetAnchor,
      placement: node.dataset.petPlacement,
      display: getComputedStyle(node).display,
      visibility: getComputedStyle(node).visibility,
      top: node.getBoundingClientRect().top,
      height: node.getBoundingClientRect().height,
    })),
  );
}

export async function verifyAnatomyMotion(avatar) {
  const drawing = avatar.locator("svg");
  await avatar.scrollIntoViewIfNeeded();
  await drawing.waitFor({ state: "attached" });
  await drawing.evaluate((node) => new Promise((resolve, reject) => {
    const initial = node.innerHTML;
    const stop = () => {
      observer.disconnect();
      clearTimeout(expiry);
    };
    const observer = new MutationObserver(() => {
      if (node.innerHTML === initial) return;
      stop();
      resolve();
    });
    const expiry = setTimeout(() => {
      stop();
      reject(new Error(
        `Anatomy did not draw a new frame (${node.closest("[data-bot-motion]")?.getAttribute("data-bot-motion")}, ${document.visibilityState})`,
      ));
    }, 12_000);
    observer.observe(node, { attributes: true, childList: true, subtree: true });
  }));
}

export async function verifyMotionPreview(page, activate, materialRequests) {
  const studio = page.getByTestId("conversation-pet-studio");
  const preview = studio.getByTestId("bot-studio-avatar");
  if (process.env.SELFHOST_ANATOMY_CLOCK_TEST) await verifyPreviewCadence(page, studio);
  const picks = studio.locator("[data-pet-shape-option]");
  await picks.first().waitFor();
  assert.equal(await picks.count(), 25);
  await picks.last().locator('svg svg[viewBox="0 0 32 32"]').waitFor({ state: "attached" });
  await activate(studio.locator('[data-pet-shape-option="cloud"]'));
  await studio.getByTestId("bot-studio-custom-color").fill("#c74ef3");
  assert.equal(await preview.locator("[data-codex-bot]").evaluate((node) => getComputedStyle(node).color), "rgb(199, 78, 243)");
  await activate(studio.locator('[data-pet-color-option="#3289ff"]'));
  await activate(studio.locator('[data-pet-size-option="large"]'));
  await activate(studio.locator('[data-pet-personality-option="playful"]'));
  await studio.locator('[data-pet-facing-option="auto"][aria-pressed="true"]').waitFor();
  await activate(studio.locator('[data-pet-facing-option="mirrored"]'));
  await preview.locator("[data-bot-mirrored]").waitFor();
  assert.equal(await preview.locator("[data-bot-mirrored]").evaluate((svg) => getComputedStyle(svg).scale), "-1 1");
  await activate(studio.locator('[data-pet-facing-option="original"]'));
  await preview.locator("[data-bot-mirrored]").waitFor({ state: "detached" });
  if (materialRequests) await verifyMaterialOptions(page, studio, preview, activate, materialRequests);
  const allActions = page.getByTestId("bot-studio-allActions");
  assert.equal(await allActions.getAttribute("aria-checked"), "false");
  await activate(allActions);
  await activate(page.getByTestId("bot-studio-followPointer"));
  await activate(page.getByTestId("bot-studio-spontaneous"));
  await preview.locator('[data-bot-shape="cloud"]').waitFor();
  assert.equal(await preview.locator("[data-codex-bot]").evaluate((node) => getComputedStyle(node).color), "rgb(50, 137, 255)");
  const screenshots = process.env.SELFHOST_BRAND_SCREENSHOTS;
  const width = page.viewportSize().width;
  if (screenshots) {
    await mkdir(screenshots, { recursive: true });
    await studio.screenshot({ path: join(screenshots, `pet-appearance-${width}.png`) });
  }
  await activate(studio.getByTestId("bot-studio-gallery-tab"));
  const cards = studio.locator("[data-bot-state-card]");
  assert.equal(await cards.count(), 53);
  const first = cards.first();
  const last = cards.last();
  await first.scrollIntoViewIfNeeded();
  const firstDrawing = first.locator('[data-bot-engine="anatomy"] svg');
  await firstDrawing.waitFor({ state: "attached" });
  const firstPlayer = await firstDrawing.elementHandle();
  const initialized = await cards.locator('[data-bot-engine="anatomy"] svg').count();
  assert.equal(await last.locator('[data-bot-engine="anatomy"]').count(), 0,
    "A card away from the initial scroll viewport has no player");
  await last.scrollIntoViewIfNeeded();
  await last.locator('[data-bot-engine="anatomy"] svg').waitFor({ state: "attached" });
  assert(await firstPlayer.evaluate((node) => node.isConnected), "Scrolling keeps an initialized player");
  console.log(`PASS initial gallery mounts (${width}px): ${initialized}/53`);
  if (materialRequests) {
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await verifyPaintedBots(card, "glass", 1);
    }
    await verifyPaintedBots(cards, "glass", 53);
  }
  await activate(studio.locator('[data-bot-group="Morphs"]'));
  assert.equal(await cards.count(), 13);
  const radar = studio.locator('[data-bot-state-card="radar"]');
  await radar.scrollIntoViewIfNeeded();
  await verifyAnatomyMotion(radar.locator('[data-bot-motion="radar"]'));
  await activate(radar);
  await studio.getByTestId("bot-studio-trigger").getByText(/搜索/u).waitFor();
  await verifyAnatomyMotion(preview.locator('[data-bot-motion="radar"]'));
  if (materialRequests) {
    await verifyPaintedBots(preview, "glass", 1);
  }
  await activate(studio.getByTestId("bot-studio-poke"));
  await activate(studio.getByTestId("bot-studio-replay"));
  if (screenshots) await studio.screenshot({ path: join(screenshots, `pet-gallery-${width}.png`) });
  await activate(studio.getByTestId("bot-studio-appearance-tab"));
}

export async function verifySavedAppearance(page) {
  const studio = page.getByTestId("conversation-pet-studio");
  await studio.locator('[data-pet-shape-option="cloud"][aria-pressed="true"]').waitFor();
  await studio.locator('[data-pet-color-option="#3289ff"][aria-pressed="true"]').waitFor();
  await studio.locator('[data-pet-size-option="large"][aria-pressed="true"]').waitFor();
  await studio.locator('[data-pet-personality-option="playful"][aria-pressed="true"]').waitFor();
  await studio.locator('[data-pet-facing-option="original"][aria-pressed="true"]').waitFor();
  assert.equal(await page.getByTestId("bot-studio-allActions").getAttribute("aria-checked"), "true");
  assert.equal(await page.getByTestId("bot-studio-followPointer").getAttribute("aria-checked"), "false");
  assert.equal(await page.getByTestId("bot-studio-spontaneous").getAttribute("aria-checked"), "false");
}

export async function verifyPetPresence(page, pet, editor, activate) {
  const pose = (motion) => pet.locator(`[data-bot-engine="anatomy"][data-bot-motion="${motion}"]`);
  assert.equal(await pet.locator("[data-bot-mirrored]").count(), 0, "The centered draft uses the original facing");
  if (process.env.SELFHOST_ANATOMY_CLOCK_TEST && page.viewportSize().width > 600) {
    await withPetRoll(page, async () => {
      await page.clock.fastForward(26_000);
      await pet.and(page.locator('[data-pet-reaction="spontaneous"]')).waitFor();
    });
    await page.clock.fastForward(85_000);
    await pose("sleeping").waitFor();
    await pet.getByRole("button").hover();
    await pose("waking").waitFor();
    await page.clock.fastForward(1_800);
  }
  const clickReaction = pet.and(page.locator('[data-pet-reaction="touch"]')).locator('[data-bot-motion]');
  await activate(pet.getByRole("button"));
  const firstReaction = await clickReaction.getAttribute("data-bot-motion");
  await activate(pet.getByRole("button"));
  assert.notEqual(await clickReaction.getAttribute("data-bot-motion"), firstReaction);
  await editor.focus();
  await Promise.all([pose("listening").waitFor(), page.keyboard.insertText("桌宠倾听")]);
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
}

export async function verifyAnatomyCatalogue(page) {
  const result = await page.evaluate(async () => {
    const source = document.querySelector('meta[name="codex-bot-anatomy"]').content;
    const { createBot, clips, lifecycleGroups, shapes } = await import(new URL(source, location.origin + "/"));
    const host = document.createElement("div");
    // SVG 的实体区域查询依赖布局。测试画布挂到屏幕外，避免干扰真实的设置页。
    host.style.cssText = "position:fixed;left:-10000px;top:0;pointer-events:none";
    host.setAttribute("aria-hidden", "true");
    document.body.append(host);
    const options = { size: 80, firstPhase: 0, frozenAt: 0, reducedMotion: false };
    const unplayed = [];
    for (const name of clips) {
      const player = createBot(host, { ...options, state: `clip:${name}` });
      await player.ready;
      const frame = player.el?.outerHTML;
      const loadedClip = player.clip;
      const step = Math.max(1, Math.floor(player.debugFrame()?.duration * 6 || 1));
      let changed = false;
      for (let sample = 0; sample < 10 && !changed; sample++) {
        player.step(step);
        changed = player.el?.outerHTML !== frame;
      }
      if (loadedClip !== name || !frame || !changed) unplayed.push(name);
      player.destroy();
    }
    const missing = [];
    for (const name of lifecycleGroups.flatMap((group) => group.states)) {
      const player = createBot(host, { ...options, state: name });
      await player.ready;
      if (player.state !== name || !player.el?.querySelector("g path[d]:not([d=''])")) {
        missing.push(name);
      }
      player.destroy();
    }
    const playlist = createBot(host, { ...options, state: "all" });
    await playlist.ready;
    const played = new Set();
    for (let sample = 0; sample < 250 && playlist.state === "all"; sample++) {
      played.add(playlist.clip);
      playlist.step(48);
    }
    playlist.destroy();
    const outlines = new Set();
    const cutoutErrors = [];
    const cutouts = (avatar) => {
      const body = avatar.el.querySelector("g path[mask]");
      if (!body) return [];
      const eyePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      return (avatar.el.querySelector("mask path").getAttribute("d")?.match(/M[^M]+/g) ?? []).map((d) => {
        eyePath.setAttribute("d", d);
        const length = eyePath.getTotalLength();
        return length > 0 && Array.from({ length: 36 }, (_, sample) =>
          body.isPointInFill(eyePath.getPointAtLength(length * sample / 36)),
        ).every(Boolean);
      });
    };
    for (const shape of shapes) {
      const player = createBot(host, { size: 32, state: "idle", shape, frontFacing: true, staticMode: true });
      await player.ready;
      const body = player.el?.querySelector('g path[fill-rule="evenodd"][d]:not([d=""])');
      if (body) outlines.add(body.getAttribute("d"));
      const eyes = shape === "sphere" ? body?.getAttribute("d").split("M").slice(2).map(Boolean) : cutouts(player);
      if (eyes?.length !== 2 || !eyes.every(Boolean)) cutoutErrors.push(`${shape}: frontal`);
      player.destroy();
    }
    for (const shape of ["cloud", "sparkle", "wedge", "crystal", "arch"]) {
      for (const state of ["working", "coding", "turntable"]) {
        const player = createBot(host, { ...options, state, shape });
        await player.ready;
        for (let sample = 0; sample < 30; sample++) {
          if (cutouts(player).includes(false)) {
            cutoutErrors.push(`${shape}: ${state}, frame ${sample * 12}`);
            break;
          }
          player.step(12);
        }
        player.destroy();
      }
    }
    host.remove();
    return { unplayed, missing, skipped: clips.filter((name) => !played.has(name)), shapes: outlines.size, cutoutErrors };
  });
  assert.deepEqual(result, { unplayed: [], missing: [], skipped: [], shapes: 25, cutoutErrors: [] });
}

export async function verifyBrandSettings(page, { activate, showTaskList, origin, threadId, anatomyEnabled, materialRequests }) {
  const mobile = page.viewportSize().width === 390;
  const pet = page.locator("[data-codex-pet]");
  const canvas = pet.locator("[data-codex-bot]");
  const dockedPet = pet.and(page.locator(`[data-pet-placement="${mobile ? "composer" : "rail"}"]`));
  const favicon = page.locator('link[rel="icon"]');
  const editor = page.getByTestId("v4-composer-input");
  await showTaskList();
  await activate(page.getByTestId("task-settings-button"));
  await activate(page.getByTestId("settings-search-open"));
  await page.getByTestId("settings-search-input").fill("桌宠");
  await activate(page.locator('[data-settings-search-result="settings.conversationPet"]'));
  await page.locator('[data-settings-search-id="settings.conversationPet"][data-settings-search-highlighted]').waitFor();
  const petToggle = page.getByRole("switch", { name: "桌宠", exact: true });
  assert.equal(await petToggle.getAttribute("aria-checked"), "true");
  if (anatomyEnabled) {
    await verifyMotionPreview(page, activate, materialRequests);
  }
  await activate(petToggle);
  assert.equal(await petToggle.getAttribute("aria-checked"), "false");
  await activate(page.locator('[data-settings-section-nav="appearance"]'));
  const themeSelect = page.locator('[data-settings-search-id="settings.themeMode"]').getByRole("combobox");
  await activate(themeSelect);
  const themeStored = waitForBrowserStateWrite(page, (key, value) =>
    key === "zcode-theme" && value === "zai-light",
  );
  await activate(page.getByRole("option", { name: "浅色", exact: true }));
  await page.waitForFunction(() =>
    document.documentElement.dataset.zcodeBrowserThemeSurface === "light",
  );
  const lightSvg = await (await page.request.get(new URL("/codex-bot-light.svg?v=4", origin).href)).text();
  assert.match(lightSvg, /fill="#161616"/);
  if (anatomyEnabled) {
    const currentIcon = decodeURIComponent(await favicon.getAttribute("href"));
    assert.match(currentIcon, /^data:image\/svg\+xml,/u, "The tab icon still uses the chosen appearance");
    assert.match(currentIcon, materialRequests ? /data:image\/png/u : /fill="#3289ff"/u);
    assert.match(lightSvg, /viewBox="10 10 44 44"/);
    assert.equal(lightSvg.match(/M[\d.]+ /g)?.length, 3, "The tab icon shows two complete eye cutouts");
  }
  await themeStored;
  await page.reload({ waitUntil: "commit" });
  if (mobile && !new URL(page.url()).searchParams.has("thread")) {
    await activate(page.getByTestId(`task-item-${threadId}`));
  }
  await editor.waitFor({ timeout: 45_000 });
  assert.equal(await pet.count(), 0);
  await showTaskList();
  await activate(page.getByTestId("task-settings-button"));
  await activate(page.locator('[data-settings-section-nav="conversationPet"]'));
  if (anatomyEnabled) await verifySavedAppearance(page);
  if (materialRequests) {
    const studio = page.getByTestId("conversation-pet-studio");
    await verifySavedMaterial(studio, studio.getByTestId("bot-studio-avatar"));
  }
  assert.equal(await petToggle.getAttribute("aria-checked"), "false");
  await activate(petToggle);
  assert.equal(await petToggle.getAttribute("aria-checked"), "true");
  await activate(page.getByTestId("settings-back-button"));
  if (mobile) {
    const targetTask = page.getByTestId(`task-item-${threadId}`);
    await activate(targetTask);
  }
  await dockedPet.waitFor();
  assert.equal(await canvas.evaluate((node) => getComputedStyle(node).color), anatomyEnabled ? "rgb(50, 137, 255)" : "rgb(22, 22, 22)");
  if (anatomyEnabled) {
    assert.equal(await canvas.getAttribute("data-bot-shape"), "cloud");
    assert.equal(await canvas.getAttribute("data-bot-mirrored"), null);
    if (materialRequests) {
      await verifyPaintedBots(dockedPet, "glass", 1);
    }
  }
}
