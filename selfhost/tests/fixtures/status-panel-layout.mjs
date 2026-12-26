import assert from "node:assert/strict";

export const statusTrigger = (page) =>
  page.getByTestId("workspace-header").getByRole("button", { name: "打开会话状态", exact: true });

export async function verifyHeaderStatusTrigger(page, expectedTitle) {
  const header = page.getByTestId("workspace-header");
  const title = header.getByTestId("workspace-title");
  const trigger = statusTrigger(page);
  await trigger.waitFor();
  assert.equal(await title.getAttribute("title"), expectedTitle);
  const { width } = await header.boundingBox();
  assert((await title.boundingBox()).width >= Math.min(410, width * 0.54), "Long titles use the available header width");
  const { clipped, remainingSpace } = await title.evaluate((heading) => {
    const text = heading.firstElementChild;
    const group = heading.parentElement;
    return {
      clipped: text.scrollWidth > text.clientWidth + 1,
      remainingSpace: group.nextElementSibling.getBoundingClientRect().left - group.getBoundingClientRect().right,
    };
  });
  if (page.viewportSize().width >= 1480) assert(!clipped, "A long path fits in the wide desktop header");
  if (clipped) assert(remainingSpace <= 10, "The title truncates after using the remaining space");
  const button = await trigger.boundingBox();
  const terminal = header.getByTestId("terminal-toggle");
  const neighbor = (await terminal.isVisible()) ? terminal : header.getByTestId("side-pane-toggle");
  const next = await neighbor.boundingBox();
  assert(button.x + button.width <= next.x, "The status button precedes the terminal or side pane action");
  assert(Math.abs(button.y + button.height / 2 - next.y - next.height / 2) <= 1);
  const color = (element) => element.evaluate((node) => getComputedStyle(node).color);
  assert.equal(await color(trigger), await color(neighbor));
  assert.equal(await trigger.getAttribute("title"), null);
  if (page.viewportSize().width >= 768) {
    await trigger.hover();
    await page
      .locator('[data-slot="tooltip-content"][data-side="bottom"]')
      .filter({ hasText: "打开会话状态" })
      .waitFor();
    await page.mouse.move(0, 0);
  }
}

export async function verifyTableInset(page, statusLeft) {
  const selector = "[data-markdown-table-virtual-scroll-track]";
  const track = page.locator(selector);
  const expand = page.getByRole("button", { name: "展开表格滚动区域", exact: true });
  await expand.waitFor();
  const before = await track.boundingBox();
  await expand.click();
  await page.waitForFunction(
    ({ selector, before }) => {
      const track = document.querySelector(selector);
      return (
        track &&
        track.getBoundingClientRect().width > before &&
        track.parentElement.getAnimations().every((animation) => animation.playState !== "running")
      );
    },
    { selector, before: before.width },
  );
  const box = await track.boundingBox();
  assert(
    box.x + box.width <= statusLeft,
    "The expanded table track must stop before the status panel",
  );
  await page.getByRole("button", { name: "收回表格滚动区域", exact: true }).click();
}

export function timelineChecks(timelineSelector) {
  async function timelineScrollTop(page) {
    return page.locator(timelineSelector).evaluate(async (element) => {
      // A native drag can mount virtual rows. Read after their measurements settle.
      let top = element.scrollTop;
      let height = element.scrollHeight;
      let stableFrames = 0;
      for (let frame = 0; frame < 20 && stableFrames < 4; frame += 1) {
        await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
        stableFrames =
          top === element.scrollTop && height === element.scrollHeight ? stableFrames + 1 : 0;
        top = element.scrollTop;
        height = element.scrollHeight;
      }
      return top;
    });
  }

  async function waitForTimelineBottom(page) {
    await page
      .waitForFunction((selector) => {
        const scroll = document.querySelector(selector);
        return (
          scroll?.dataset.following === "true" &&
          scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 2
        );
      }, timelineSelector)
      .catch(async (error) => {
        const state = await page.locator(timelineSelector).evaluate((scroll) => ({
          following: scroll.dataset.following,
          top: scroll.scrollTop,
          bottom: scroll.scrollHeight - scroll.clientHeight,
        }));
        throw new Error(`The timeline did not reach the bottom: ${JSON.stringify(state)}`, {
          cause: error,
        });
      });
  }

  async function verifyIndependentStatusScroll(page, selector) {
    const before = await timelineScrollTop(page);
    const scroller = page.locator(selector);
    const { x, y, range } = await scroller.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        x: bounds.left + 5,
        y: bounds.top + 60,
        range: element.scrollHeight - element.clientHeight,
      };
    });
    assert(range > 0, "The fixture needs a long status panel");
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, range + 120);
    await page.waitForFunction((area) => document.querySelector(area)?.scrollTop > 0, selector);
    assert.equal(await timelineScrollTop(page), before);
    await scroller.evaluate((element) => (element.scrollTop = 0));
  }
  return { timelineScrollTop, waitForTimelineBottom, verifyIndependentStatusScroll };
}
