import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = "http://bot-bake.invalid";
const html = '<!doctype html><meta charset="utf-8"><script type="module" src="/baker.mjs"></script>';

export async function openBotBaker(publicDir, anatomy, materials) {
  const sources = new Map([
    ["/anatomy.mjs", join(publicDir, anatomy)],
    ["/baker.mjs", new URL("bot-bake-page.mjs", import.meta.url)],
    ["/paint.mjs", new URL("bot-svg-paint.mjs", import.meta.url)],
    ...Object.values(materials).map((path) => ["/" + path, join(publicDir, path)]),
  ]);
  const files = new Map(await Promise.all([...sources].map(async ([path, file]) => [path, await readFile(file)])));
  const executablePath = process.env.CODEX_WEB_BOT_CHROMIUM_PATH;
  const browser = await chromium.launch({
    executablePath,
    channel: executablePath ? undefined : "chrome",
    args: ["--proxy-server=direct://"],
  });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      // Chromium 只加载构建时生成的模块，工作参数不会成为地址或页面源码。
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ body: html, contentType: "text/html" });
      const body = files.get(url.pathname);
      return body ? route.fulfill({ body, contentType: "text/javascript" }) : route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin);
    await page.waitForFunction(() => globalThis.botBaker != null);
    return {
      version: browser.version(),
      async bake(operation, request) {
        let deadline;
        try {
          return await Promise.race([
            page.evaluate(([name, input]) => globalThis.botBaker[name](input), [operation, request]),
            new Promise((_, reject) => {
              deadline = setTimeout(() => reject(new Error(`Timed out baking ${operation} for ${request.shape}`)), 120000);
            }),
          ]);
        } finally {
          clearTimeout(deadline);
        }
      },
      close: () => browser.close(),
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
