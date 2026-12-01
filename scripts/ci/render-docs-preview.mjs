import { execFileSync } from "node:child_process";
import { extname } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { chromium } from "playwright";
import config from "../../configs/default.json" with { type: "json" };

const output = process.argv[2];
if (!output) throw new Error("Pass an output PNG path.");

const tree = execFileSync("git", ["rev-parse", "HEAD:docs"], { encoding: "utf8" }).trim();
const origin = "https://docs.example";
const mediaTypes = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2"
};
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  const page = await browser.newPage({
    ...config.playwright,
    offline: true,
    serviceWorkers: "block",
    reducedMotion: "reduce"
  });
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
    const contentType = mediaTypes[extname(file)];
    if (
      url.origin !== origin ||
      !contentType ||
      (file !== "index.html" && !file.startsWith("assets/"))
    ) {
      return route.abort();
    }
    // Read Git blobs so symlinks and untracked files cannot expose runner files.
    const body = execFileSync("git", ["cat-file", "blob", `${tree}:${file}`]);
    return route.fulfill({ contentType, body });
  });
  await page.goto(origin, { waitUntil: "networkidle" });
  await page.evaluate(() => globalThis.document.fonts.ready);
  await page.screenshot({ path: output, fullPage: true, animations: "disabled" });
} finally {
  await browser.close();
}
