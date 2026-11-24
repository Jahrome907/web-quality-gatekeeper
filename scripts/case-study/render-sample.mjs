import { readFile, writeFile } from "node:fs/promises";
import { env } from "node:process";
import { fileURLToPath, URL } from "node:url";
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
} finally {
  await browser.close();
}
