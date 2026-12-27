import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });

export async function codexManagerFixture(page) {
  const calls = [];
  const late = Promise.withResolvers();
  const ticket = randomUUID();
  let updated = false;
  let quotaReads = 0;
  await page.route("**/api/selfhost/codex", async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    const { hostId, operation } = body;
    assert.equal(route.request().method(), "POST");
    if (operation === "quota") {
      if (hostId === 2) return route.fulfill({ json: { status: "apiKey" } });
      quotaReads++;
      if (quotaReads === 2) return route.fulfill({ status: 503, json: {} });
      if (quotaReads === 3) await late.promise;
      return route
        .fulfill({
          json: {
            status: "available",
            plan: "plus",
            resetCredits: 2,
            buckets: [
              {
                id: "codex",
                name: "Codex",
                primary: { usedPercent: 23, windowDurationMins: 300, resetsAt: 1900000000 },
                secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: null },
                credits: { balance: "12.50", unlimited: false, hasCredits: true },
              },
              { id: "spark", name: "Spark", primary: { usedPercent: 5, windowDurationMins: 60 } },
            ],
          },
        })
        .catch(() => {});
    }
    if (operation === "update") {
      assert.deepEqual(body, { hostId: 1, operation: "update", confirmation: ticket });
      updated = true;
      return route.fulfill({ json: { status: "updated" } });
    }
    assert.equal(operation, "check");
    const upgrade = hostId === 1 && !updated;
    return route.fulfill({
      json: {
        cli: upgrade ? "0.172.0" : "0.180.0",
        server: "0.180.0",
        managed: true,
        latest: "0.180.0",
        action: upgrade ? "cli" : null,
        confirmation: upgrade ? ticket : null,
      },
    });
  });

  const panel = page.getByTestId("selfhost-codex-manager");
  const updates = () => calls.filter(({ operation }) => operation === "update").length;
  return {
    async fromCatalog(catalog) {
      const before = page.url();
      assert.equal(calls.length, 0, "no automatic account or update probes on startup");
      await button(catalog, "额度与更新").first().click();
      await panel.getByText("Spark", { exact: true }).waitFor();
      await panel.getByText("剩余 77%", { exact: true }).waitFor();
      await panel.getByText("剩余 0%", { exact: true }).waitFor();
      await panel.getByText(/12\.50/).waitFor();
      assert.equal(await panel.getByRole("progressbar").count(), 3);
      assert.equal(await panel.evaluate((node) => node.scrollWidth > node.clientWidth), false);
      await button(panel, "更新 Codex").click();
      await button(panel, "取消").click();
      assert.equal(updates(), 0);
      await button(panel, "刷新额度").click();
      await panel.getByText(/读取额度失败/).waitFor();
      await button(panel, "更新 Codex").click();
      await button(panel, "确认更新").click();
      await panel.getByText("Codex CLI 已更新", { exact: true }).waitFor();
      await panel.getByText("已是最新版本", { exact: true }).waitFor();
      assert.equal(updates(), 1);
      assert.equal(await panel.getByText("0.172.0", { exact: true }).count(), 0);
      assert.ok(calls.every(({ hostId }) => hostId === 1));
      await button(panel, "刷新额度").click();
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
      assert.equal(page.url(), before);
    },
    async fromAccount(footer) {
      const before = page.url();
      await footer.click();
      await page.getByRole("menuitem", { name: "Codex 额度与更新" }).click();
      await panel.getByText(/API Key/).waitFor();
      late.resolve();
      await panel.getByText("已是最新版本", { exact: true }).waitFor();
      assert.equal(await panel.getByText("Spark", { exact: true }).count(), 0);
      assert.equal(updates(), 1);
      assert.equal(calls.at(-1).hostId, 2);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
      assert.equal(page.url(), before);
    },
  };
}
