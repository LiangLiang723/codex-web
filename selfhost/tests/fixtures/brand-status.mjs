import assert from "node:assert/strict";
import { withPetRoll } from "./brand-cadence.mjs";
import { verifyAnatomyMotion } from "./brand-motion.mjs";
import { verifyPaintedBots } from "./brand-materials.mjs";
import { browserStateFixture } from "./browser-state.mjs";

function workCadenceCase(width) {
  if (width === 390) return { personality: "playful", midpoint: 20_000 };
  if (width === 1480) return { personality: "calm", midpoint: 97_500 };
  return { personality: "curious", midpoint: 45_000 };
}

export async function prepareStatusBrowserPage(page) {
  const width = page.viewportSize().width;
  const styled = Boolean(process.env.SELFHOST_BOT_MATERIALS_TEST);
  // 工具短间隙的验收需要控制页面启动时创建的计时器。
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.setItem("selfhost.auth", "status-test-fixture");
  });
  return browserStateFixture({
    "zcode-locale-preference": "zh-CN",
    "codex-web:conversation-pet-preferences": JSON.stringify({
      allActions: false,
      personality: process.env.SELFHOST_ANATOMY_CLOCK_TEST ? workCadenceCase(width).personality : "curious",
      ...(styled ? { material: "fluffy", color: "#c74ef3" } : {}),
    }),
  });
}

async function verifyFullPetActionRound(page, pet, startTurn) {
  const catalogue = await page.evaluate(async () => {
    const modulePath = document.querySelector('meta[name="codex-bot-anatomy"]').content;
    const { states, stateDurations } = await import(new URL(modulePath, location.origin + "/"));
    return { states: Object.keys(states), durations: stateDurations };
  });
  assert.equal(catalogue.states.length, 53);
  const action = pet.and(page.locator('[data-pet-reaction="spontaneous"]'));
  const played = [];
  // 前面的布局和活动用例也会消耗空闲动作。先进入真实设置，再从开启全动作的那一刻计数。
  await page.getByTestId("task-settings-button").click();
  await page.locator('[data-settings-section-nav="conversationPet"]').click();
  const allActions = page.getByTestId("bot-studio-allActions");
  assert.equal(await allActions.getAttribute("aria-checked"), "false");
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  try {
    await allActions.dispatchEvent("click");
    assert.equal(await allActions.getAttribute("aria-checked"), "true");
    await page.getByTestId("settings-back-button").dispatchEvent("click");
    await page.clock.runFor(500);
    await pet.locator('[data-bot-engine="anatomy"]').waitFor({ state: "attached" });
    startTurn();
    await page.clock.runFor(2_600);
    await pet.locator('[data-bot-motion="working"]').waitFor();
    for (const _state of catalogue.states) {
      if ((await action.count()) === 0) await page.clock.fastForward(56_000);
      await page.clock.runFor(80);
      const { motion, drawing, reaction } = await pet.evaluate((node) => {
        const svg = node.querySelector('[data-bot-engine="anatomy"]');
        return {
          motion: svg?.getAttribute("data-bot-motion"),
          drawing: Boolean(svg?.querySelector("svg")),
          reaction: node.getAttribute("data-pet-reaction"),
        };
      });
      assert.equal(reaction, "spontaneous", `Expected autonomous action ${played.length + 1}, saw ${motion}`);
      assert(drawing, `${motion} did not mount the live renderer`);
      assert(!played.includes(motion), `${motion} repeated before the round finished`);
      played.push(motion);
      await page.clock.fastForward(catalogue.durations[motion] + 100);
      await action.waitFor({ state: "detached" });
    }
  } finally {
    await page.clock.resume();
  }
  assert.deepEqual(played.sort(), catalogue.states.sort());
  console.log("PASS all 53 native states in a live pet rotation");
}

async function verifyWorkCadence(page, pet, workingLine, emit, turn) {
  const petAvatar = pet.locator('[data-codex-bot="working"]');
  const lineAvatar = workingLine.locator('[data-codex-bot="working"]');
  const assertSharedMotion = async (motion) => {
    assert.equal(await petAvatar.getAttribute("data-bot-motion"), motion, "Conversation pet motion");
    assert.equal(await lineAvatar.getAttribute("data-bot-motion"), motion, "Work row motion");
  };
  const start = async (name) => {
    const item = {
      id: `cadence-${name}`,
      turnId: turn.id,
      type: "commandExecution",
      command: `cat /fixture/${name}.txt`,
      commandActions: [{ type: "read", name: `${name}.txt`, path: `/fixture/${name}.txt`, command: `cat ${name}.txt` }],
      status: "inProgress",
      startedAtMs: 1_000,
    };
    emit({ type: "timeline.item.upsert", item });
    await page.clock.runFor(100);
    return item;
  };
  const complete = (item) => emit({
    type: "timeline.item.upsert",
    item: { ...item, status: "completed", completedAtMs: 2_000 },
  });

  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  try {
    const startedAt = await page.evaluate(() => performance.now());
    emit({ type: "turn.started", turn });
    await page.clock.runFor(100);
    await assertSharedMotion("progress");
    await page.clock.runFor(2_400);
    await assertSharedMotion("working");

    for (const name of ["short-a", "short-b"]) {
      const command = await start(name);
      await page.clock.runFor(250);
      await assertSharedMotion("working");
      complete(command);
      await page.clock.runFor(250);
      await assertSharedMotion("working");
    }

    const sustained = await start("sustained");
    await page.clock.runFor(1_000);
    await assertSharedMotion("running");
    complete(sustained);
    await page.clock.runFor(250);
    await assertSharedMotion("running");
    await page.clock.runFor(850);
    await assertSharedMotion("working");

    if (process.env.SELFHOST_ANATOMY_CLOCK_TEST) {
      const { personality, midpoint } = workCadenceCase(page.viewportSize().width);
      const elapsed = (await page.evaluate(() => performance.now())) - startedAt;
      await page.clock.fastForward(midpoint - elapsed - 250);
      assert.equal(await pet.getAttribute("data-pet-reaction"), null, personality + " before its work opportunity");
      await page.clock.fastForward(500);
      assert.equal(await pet.getAttribute("data-pet-reaction"), "spontaneous", personality + " kept the opportunity across tool changes");
      assert.equal(await lineAvatar.getAttribute("data-bot-motion"), "working", "Work row continues its real activity");
    }
    const approval = await start("approval");
    await page.clock.runFor(250);
    const requestId = 241;
    emit({ type: "timeline.item.upsert", item: {
      ...approval,
      status: "waitingForApproval",
      pendingApproval: {
        requestId,
        method: "item/commandExecution/requestApproval",
        params: { command: approval.command },
      },
    } });
    const choices = page.getByRole("listbox", { name: "需要权限" });
    await page.clock.runFor(100);
    await choices.waitFor();
    assert.equal(await petAvatar.getAttribute("data-bot-motion"), "blocked");
    await page.clock.runFor(1_000);
    assert.equal(await petAvatar.getAttribute("data-bot-motion"), "blocked");
    emit({ type: "serverRequest.resolved", requestId });
    complete(approval);
    await page.clock.runFor(100);
    await choices.waitFor({ state: "hidden" });
    await assertSharedMotion("working");

    const ending = await start("ending");
    await assertSharedMotion("working");
    emit({ type: "turn.completed", turn: {
      ...turn,
      status: "completed",
      items: [...turn.items, { ...ending, status: "completed", completedAtMs: 2_000 }],
    } });
    const finished = pet.locator('[data-codex-bot="idle"][data-bot-motion="finished"]');
    await page.clock.runFor(100);
    await finished.waitFor({ state: "attached" });
    await page.clock.runFor(1_000);
    assert.equal(await finished.count(), 1, "A pending tool motion must not resume after completion");
    console.log("PASS shared work motion through brief tools, sustained work, approval, and completion");
  } finally {
    await page.clock.resume();
  }
}

export async function verifyBotStatus(page, pet, emit) {
  const fullRound = Boolean(process.env.SELFHOST_ALL_PET_ACTIONS) && page.viewportSize().width === 1236;
  const activityTurnId = "bot-activity-fixture";
  const activityUser = {
    id: "bot-activity-user",
    type: "userMessage",
    content: [{ type: "text", text: "检查 Bot 工作状态" }],
  };
  const activityTurn = {
    id: activityTurnId,
    status: "inProgress",
    startedAt: Math.floor(Date.now() / 1000),
    items: [activityUser],
  };
  const workingPet = pet.locator('[data-codex-bot="working"]');
  const anatomyEnabled = (await page.locator('meta[name="codex-bot-anatomy"]').count()) === 1;
  const styled = anatomyEnabled && process.env.SELFHOST_BOT_MATERIALS_TEST;
  const workingLine = page.locator("[data-chat-loading-icon]");
  if (anatomyEnabled) {
    await withPetRoll(page, () => verifyWorkCadence(page, pet, workingLine, emit, {
      ...activityTurn,
      id: "bot-work-cadence-fixture",
      items: [{ ...activityUser, id: "bot-work-cadence-user", content: [{ type: "text", text: "检查桌宠动作过渡" }] }],
    }));
  }
  const startTurn = () => emit({ type: "turn.started", turn: activityTurn });
  if (fullRound && anatomyEnabled) await verifyFullPetActionRound(page, pet, startTurn);
  else startTurn();
  await workingPet.waitFor();
  await pet.locator("[data-bot-mirrored]").waitFor();
  await workingLine.locator('[data-codex-bot="working"]').waitFor();
  if (anatomyEnabled) {
    assert.equal(await workingLine.locator('[data-codex-bot="working"]').getAttribute("viewBox"), "0 0 20 20");
    await verifyAnatomyMotion(workingLine.locator('[data-bot-motion="working"]'));
    if (styled) {
      await verifyPaintedBots(workingLine, "fluffy", 1, "#c74ef3");
      await verifyPaintedBots(pet, "fluffy", 1, "#c74ef3");
    }
    if (fullRound) {
      await page.clock.fastForward(56_000);
      await pet.and(page.locator('[data-pet-reaction="spontaneous"]')).waitFor();
    }
    if (process.env.SELFHOST_ANATOMY_CLOCK_TEST && !fullRound) {
      await withPetRoll(page, async () => {
        await page.clock.fastForward(workCadenceCase(page.viewportSize().width).midpoint * 2);
        await pet.and(page.locator('[data-pet-reaction="spontaneous"]')).waitFor();
      });
      await workingLine.locator('[data-bot-motion="working"]').waitFor();
    }
  }
  await page
    .locator('[data-zcode-chat-loading-animate="true"]')
    .getByText("工作中", { exact: true })
    .waitFor();
  const reasoningItem = {
    id: "bot-activity-reasoning",
    turnId: activityTurnId,
    type: "reasoning",
    summary: [],
    startedAtMs: 1000,
    status: "inProgress",
  };
  emit({ type: "timeline.item.upsert", item: reasoningItem });
  const nativeCaption = "Checking App Server watch APIs";
  emit({
    type: "timeline.item.delta",
    turnId: activityTurnId,
    itemId: reasoningItem.id,
    channel: "reasoningSummary",
    summaryIndex: 0,
    delta: "**" + nativeCaption + "**",
  });
  const thinking = page.locator('[data-summary-leading-icon][data-codex-bot="thinking"]');
  await thinking.waitFor();
  await page.getByText(nativeCaption, { exact: true }).waitFor();
  if (anatomyEnabled) await verifyAnatomyMotion(thinking);
  if (styled) await verifyPaintedBots(thinking, "fluffy", 1, "#c74ef3");
  const command = {
    id: "bot-activity-command",
    turnId: activityTurnId,
    type: "commandExecution",
    command: "printf fixture",
    status: "inProgress",
    startedAtMs: 6000,
    commandActions: ["status-panel.mjs", "status-panel.mjs", "brand-status.mjs", "BotActivity.tsx"].map(
      (name) => ({ type: "read", name, path: "/fixture/" + name, command: "cat " + name }),
    ),
  };
  const computer = {
    id: "bot-activity-computer",
    turnId: activityTurnId,
    type: "mcpToolCall",
    server: "computer-use",
    tool: "mcp__plugin_zcode-cua_computer-use__get_app_state",
    status: "inProgress",
  };
  if (anatomyEnabled) {
    await pet.locator('[data-bot-engine="anatomy"][data-bot-motion="thinking"]').waitFor();
    assert.equal(await pet.and(page.locator('[data-pet-reaction="spontaneous"]')).count(), 0);
    await page.clock.fastForward(3_200);
    assert.equal(await thinking.getAttribute("data-bot-motion"), "thinking", "Thinking has no fixed three-second curious interlude");
    assert.equal(await workingPet.getAttribute("data-bot-motion"), "thinking");
  }
  const completedReasoning = {
    ...reasoningItem,
    summary: ["**" + nativeCaption + "**"],
    completedAtMs: 5800,
    status: "completed",
  };
  emit({ type: "timeline.item.upsert", item: completedReasoning });
  await page.getByText(/持续了.*5.*秒/).waitFor();
  await page.getByText("正在思考", { exact: true }).waitFor({ state: "hidden" });
  emit({ type: "timeline.item.upsert", item: {
    ...completedReasoning,
    id: "bot-activity-reasoning-next",
    summary: ["Checking gallery card selection"],
  } });
  const group = page.locator("[data-consecutive-summary-group]").filter({
    hasText: "Checking gallery card selection",
  });
  const groupTrigger = group.locator("[data-summary-group-trigger]");
  await groupTrigger.locator('[data-codex-bot="thinking"]').waitFor();
  await groupTrigger.click();
  await groupTrigger.locator('[data-codex-bot="thinking"]').waitFor();
  assert.equal(await groupTrigger.locator(".lucide-brain").count(), 0);
  emit({ type: "timeline.item.upsert", item: command });
  const reads = group.locator("[data-native-command-action]");
  await reads.last().waitFor();
  assert.deepEqual(await reads.allTextContents(), [
    "正在读取 status-panel.mjs",
    "正在读取 status-panel.mjs",
    "正在读取 brand-status.mjs",
    "正在读取 BotActivity.tsx",
  ]);
  if (anatomyEnabled) {
    await pet.locator('[data-bot-engine="anatomy"][data-bot-motion="running"]').waitFor();
  }
  const completedCommand = { ...command, status: "completed", completedAtMs: 8000, aggregatedOutput: "fixture command stdout" };
  emit({ type: "timeline.item.upsert", item: completedCommand });
  await group.locator("[data-native-command-duration]").getByText("2 秒", { exact: true }).waitFor();
  await reads.filter({ hasText: "已读取 BotActivity.tsx" }).waitFor();
  await group.getByTestId(`tool-summary-trigger-${command.id}`).click();
  await group.getByTestId("execute-detail").getByText("fixture command stdout", { exact: true }).waitFor();
  if (anatomyEnabled) {
    emit({ type: "timeline.item.upsert", item: computer });
    await pet.locator('[data-bot-engine="anatomy"][data-bot-motion="controlling"]').waitFor();
  }
  const animatedDrawing = anatomyEnabled ? await workingPet.locator("svg").elementHandle() : null;
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (animatedDrawing) {
    // 媒体偏好切换后，先等旧播放器卸载，再采样静态绘制。
    await page.waitForFunction((node) => !node.isConnected, animatedDrawing);
  }
  const stayedStill = await workingPet
    .locator('path[fill-rule="evenodd"][d]:not([d=""])').first()
    .evaluate(async (path) => {
    await new Promise(requestAnimationFrame);
    const before = path.getAttribute("d");
    await new Promise(requestAnimationFrame);
    return path.getAttribute("d") === before;
    });
  assert(stayedStill);
  emit({
    type: "turn.completed",
    turn: {
      id: activityTurnId,
      status: "completed",
      items: [
        activityUser,
        completedReasoning,
        completedCommand,
        ...(anatomyEnabled ? [{ ...computer, status: "completed" }] : []),
      ],
    },
  });
  await pet.locator('[data-codex-bot="idle"]').waitFor();
  if (anatomyEnabled) {
    await pet.locator('[data-bot-engine="anatomy"][data-bot-motion="finished"]').waitFor();
    if (fullRound) {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await verifyAnatomyMotion(pet.locator('[data-bot-engine="anatomy"]'));
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
      try {
        await page.clock.fastForward(90_000);
        await pet.locator('[data-bot-motion="sleeping"]').waitFor();
        await page.clock.fastForward(25_100);
        await pet.locator('[data-bot-motion="waking"]').waitFor();
        await page.clock.fastForward(1_800);
        await page.clock.fastForward(25_100);
        await pet.and(page.locator('[data-pet-reaction="spontaneous"]')).waitFor();
      } finally {
        await page.clock.resume();
      }
      console.log("PASS the full pool resumes after an idle nap");
    }
  }
}

async function verifyStartup(page, origin, reducedMotion) {
  await page.emulateMedia({ reducedMotion });
  const app = Promise.withResolvers();
  const account = Promise.withResolvers();
  const retry = Promise.withResolvers();
  let accountReads = 0;
  await page.addInitScript(() => localStorage.setItem("selfhost.auth", "startup-test-fixture"));
  await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await app.promise;
    await route.continue();
  });
  await page.route("**/api/selfhost/browser-state", async (route) => {
    if (accountReads++ === 0) {
      await account.promise;
      return route.fulfill({ status: 503, json: { error: "Fixture startup failure" } });
    }
    await retry.promise;
    return route.fulfill({ json: {} });
  });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { username: "startup-test-fixture", avatar: null } } }),
  );
  await page.route("**/api/selfhost/shares", (route) =>
    route.fulfill({ json: { title: "Startup fixture", history: [] } }),
  );
  try {
    await page.goto(new URL("/?share=startup-fixture", origin).href, { waitUntil: "commit" });
    const splash = page.locator("#zcode-boot-screen");
    await splash.waitFor();
    const anatomy = (await page.locator('meta[name="codex-bot-anatomy"]').count()) === 1;
    if (await page.locator('meta[name="codex-bot-baked"]').count()) {
      // 正式资源包等外观恢复才显宠物。主包被本用例拦住时先验隐藏，再模拟真实的外观投影。
      const mark = splash.locator(".zcode-boot-loading__mark");
      assert.equal(await mark.evaluate((node) => getComputedStyle(node).opacity), "0");
      assert.equal(await mark.locator("svg").count(), 0);
      await page.evaluate(() => { document.documentElement.dataset.codexBotMaterial = "flat"; });
    }
    if (anatomy) {
      const mark = splash.locator('[data-bot-engine="anatomy"]');
      await mark.waitFor();
      assert.equal(await mark.getAttribute("data-bot-motion"), "idle");
      await mark.locator("svg path[d]").first().waitFor({ state: "attached" });
    }
    const frames = await splash.evaluate(async (element, reduced) => {
      const read = () => {
        const paths = Array.from(element.querySelectorAll("svg path[d]"));
        return paths.length
          ? JSON.stringify(paths.map((path) => path.getAttribute("d")))
          : getComputedStyle(element.querySelector(".zcode-boot-loading__logo")).transform;
      };
      const samples = new Set();
      const start = performance.now();
      // 原生 idle 有停顿，软件渲染的浏览器还要等第一次材质上传。
      while (performance.now() - start < (reduced ? 500 : 3_000)) {
        await new Promise(requestAnimationFrame);
        samples.add(read());
        if (!reduced && samples.size > 1) break;
      }
      return samples.size;
    }, reducedMotion === "reduce");
    assert.equal(frames > 1, reducedMotion === "no-preference", "The initial splash follows motion preferences");
    const oldSplash = await splash.elementHandle();

    app.resolve();
    const waiting = page.locator("#zcode-web-app .zcode-boot-loading");
    await waiting.waitFor({ state: "attached" });
    assert.equal(await waiting.locator("[data-app-logo]").count(), 0,
      "The covered React view does not mount a second startup player");

    account.resolve();
    await splash.waitFor({ state: "detached" });
    assert.equal(await oldSplash.evaluate((node) => Boolean(node.querySelector("svg"))), false,
      "The removed HTML splash has released its player");
    await page.getByTestId("selfhost-browser-state-retry").click();
    await waiting.waitFor();
    const mark = waiting.locator(anatomy ? '[data-app-logo][data-bot-engine="anatomy"]' : "[data-app-logo]");
    await mark.locator("path[d]").first().waitFor({ state: "attached" });
    if (anatomy) assert.equal(await mark.getAttribute("data-bot-motion"), "idle");

    retry.resolve();
    await page.getByRole("heading", { name: "Startup fixture" }).waitFor({ timeout: 30_000 });
    await waiting.waitFor({ state: "detached" });
  } finally {
    app.resolve();
    account.resolve();
    retry.resolve();
  }
}

export async function verifyBrowserStartup(browser, origin) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    try {
      await verifyStartup(page, origin, reducedMotion);
      console.log(`PASS idle startup splash (${reducedMotion})`);
    } finally {
      await page.close();
    }
  }
}

export async function verifyCompactPet(pane) {
  const pet = pane.locator('[data-codex-pet][data-pet-placement="composer"]');
  await pet.waitFor();
  const anchor = pane.locator('[data-codex-pet-anchor="composer"]');
  const dock = pane.locator("[data-v4-composer-dock-content]");
  const transition = pane.getByTestId("conversation-bottom-dock-transition");
  const [slot, dockBox, transitionBox] = await Promise.all(
    [anchor, dock, transition].map((element) => element.boundingBox()),
  );
  assert.equal(await anchor.evaluate((element) => getComputedStyle(element).position), "static");
  assert(slot.height > 0 && Math.abs(dockBox.height - transitionBox.height - slot.height) <= 1);
  assert(Math.abs(slot.y + slot.height - transitionBox.y) <= 1, "The compact pet has its own row above the dock");
  assert(slot.x + slot.width <= dockBox.x + dockBox.width, "The pet is at the upper right of the dock");
}

export async function verifyReadOnlyPet(pane, placement) {
  await pane.getByText("另一会话内容", { exact: true }).waitFor();
  const notice = pane.getByTestId("v4-workspace-readonly-notice");
  await notice.getByText(/此会话由另一端持有/).waitFor();
  assert.equal(await pane.getByTestId("v4-composer-input").count(), 0);
  assert(await notice.getByRole("button", { name: "重新连接", exact: true }).isEnabled());
  if (placement === "composer") await verifyCompactPet(pane);
  else await pane.locator('[data-codex-pet][data-pet-placement="rail"]').waitFor();
  assert.equal(await pane.locator("[data-codex-pet]").count(), 1);
}
