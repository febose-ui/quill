// Renders src/icons/icon.svg to the PNG sizes the manifest needs, using the
// Playwright Chromium that the e2e tests already depend on.
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "src", "icons");
const svg = await readFile(join(dir, "icon.svg"), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`);
  await page.locator("svg").screenshot({ path: join(dir, `icon${size}.png`), omitBackground: true });
  console.log("icon", size);
}
await browser.close();
