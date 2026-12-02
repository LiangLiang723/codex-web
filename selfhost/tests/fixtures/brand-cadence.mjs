import assert from "node:assert/strict";

// 只在已挂载页面的受控时钟窗口固定抽样，退出后还原页面随机源。
export async function withPetRoll(page, run) {
  await page.evaluate(() => { window.petFixtureOriginalRandom = Math.random; });
  const setRoll = (value) => page.evaluate((sample) => { Math.random = () => sample; }, value);
  try {
    await setRoll(0.5);
    await run(setRoll);
  } finally {
    await page.evaluate(() => {
      Math.random = window.petFixtureOriginalRandom;
      delete window.petFixtureOriginalRandom;
    });
  }
}

export async function verifyPreviewCadence(page, studio) {
  const preview = studio.getByTestId("bot-studio-avatar");
  const motion = () => preview.locator("[data-bot-motion]").getAttribute("data-bot-motion");
  const choose = async (personality) => {
    const button = studio.locator(`[data-pet-personality-option="${personality}"]`);
    await button.dispatchEvent("click");
    assert.equal(await button.getAttribute("aria-pressed"), "true");
  };
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  try {
    await withPetRoll(page, async (setRoll) => {
      for (const [personality, wait] of [["playful", 9_000], ["curious", 20_000], ["calm", 37_500]]) {
        await choose(personality);
        await page.clock.fastForward(wait - 100);
        assert.equal(await motion(), "idle", personality + " preview before opportunity");
        await page.clock.fastForward(110);
        assert.equal(await preview.getAttribute("data-pet-reaction"), "spontaneous", personality + " preview at opportunity");
      }
      await choose("playful");
      await setRoll(0.1);
      await page.clock.fastForward(9_010);
      assert.equal(await motion(), "idle", "An opportunity can leave the base motion playing");
      await setRoll(0.5);
      await page.clock.fastForward(6_610);
      assert.equal(await preview.getAttribute("data-pet-reaction"), "spontaneous");
      const first = await motion();
      const duration = await page.evaluate(async (name) => {
        const path = document.querySelector('meta[name="codex-bot-anatomy"]').content;
        return (await import("/" + path)).stateDurations[name];
      }, first);
      await page.clock.fastForward(duration + 10);
      assert.equal(await motion(), "idle");
      await page.clock.fastForward(9_010);
      assert.equal(await preview.getAttribute("data-pet-reaction"), "spontaneous");
      assert.notEqual(await motion(), first, "Consecutive optional gestures should differ");
      const spontaneous = page.getByTestId("bot-studio-spontaneous");
      await spontaneous.dispatchEvent("click");
      await page.clock.fastForward(30_000);
      assert.equal(await motion(), "idle");
      await preview.dispatchEvent("click");
      assert.equal(await preview.getAttribute("data-pet-reaction"), "touch", "Touch still responds when spontaneous gestures are off");
      await spontaneous.dispatchEvent("click");
    });
  } finally {
    await page.clock.resume();
  }
  console.log("PASS real settings preview, all three personality delays, skipped and non-repeating gestures");
}
