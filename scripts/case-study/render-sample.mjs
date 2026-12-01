import { readFile, writeFile } from "node:fs/promises";
import { env } from "node:process";
import { fileURLToPath, URL } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { gatekeeperLogo } from "../../src/report/templates/brand.ts";
import { comparisonScript } from "../../src/report/templates/imageComparison.ts";
import { chromium } from "playwright";
import { buildHtmlReport } from "../../src/report/html.ts";
import { resolveBrowserExecutablePath } from "../../src/utils/browserExecutable.ts";

const docs = new URL("../../docs/", import.meta.url);
const recorded = JSON.parse(await readFile(new URL("proof/fixture-summary.v2.json", docs), "utf8"));
const report = new URL("proof/fixture-report.html", docs);
const html = buildHtmlReport({
  kind: "aggregate",
  summary: recorded,
  steps: recorded.pages[0].steps
});
await writeFile(report, `${html.replace(/[ \t]+$/gm, "")}\n`);

await writeFile(new URL("assets/compare.js", docs), comparisonScript.trim() + "\n");
await writeFile(new URL("assets/gatekeeper.svg", docs), gatekeeperLogo + "\n");

const browser = await chromium.launch({
  executablePath: resolveBrowserExecutablePath(env.CHROME_PATH)
});
try {
  const page = await browser.newPage({
    viewport: { width: 1040, height: 500 },
    colorScheme: "dark",
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce"
  });
  await page.goto(report.href);
  await page.locator('[data-theme="dark"] .score-list').waitFor();
  await page.screenshot({ path: fileURLToPath(new URL("assets/report-screenshot.png", docs)) });

  const fixture = await browser.newPage({
    viewport: { width: 544, height: 700 },
    deviceScaleFactor: 2,
    colorScheme: "light"
  });
  await fixture.goto(new URL("../../tests/fixtures/site/index.html", import.meta.url).href);
  const table = fixture.locator("#incidents");
  const clip = await table.evaluate((element) => {
    const box = element.getBoundingClientRect();
    element.style.minHeight = Math.ceil(box.height) + "px";
    return {
      x: Math.floor(box.left + element.ownerDocument.defaultView.scrollX) - 12,
      y: Math.floor(box.top + element.ownerDocument.defaultView.scrollY) - 12,
      width: Math.ceil(box.width) + 24,
      height: Math.ceil(box.height) + 24
    };
  });
  const capture = async (name) =>
    PNG.sync.read(
      await fixture.screenshot({
        fullPage: true,
        clip,
        path: fileURLToPath(new URL(`assets/fixture-${name}.png`, docs))
      })
    );
  const before = await capture("baseline");
  await fixture.addStyleTag({ content: "#incidents td { padding-block: 3px; }" });
  const after = await capture("current");
  if (before.width !== after.width || before.height !== after.height) {
    throw new Error("The fixture comparison must use matching viewports.");
  }
  const difference = new PNG({ width: before.width, height: before.height });
  const pixels = pixelmatch(before.data, after.data, difference.data, before.width, before.height, {
    threshold: 0.1,
    diffMask: true,
    diffColor: [196, 57, 40]
  });
  if (!pixels) throw new Error("The fixture comparison did not capture the spacing change.");
  await writeFile(new URL("assets/fixture-difference.png", docs), PNG.sync.write(difference));
} finally {
  await browser.close();
}
