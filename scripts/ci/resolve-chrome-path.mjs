/* global console, process */
import { appendFileSync } from "node:fs";
import { resolveBrowserExecutablePath } from "../../src/utils/browserExecutable.ts";

const chromePath = resolveBrowserExecutablePath(process.env.CHROME_PATH);
if (chromePath) {
  console.log(chromePath);
  if (process.env.GITHUB_ENV) {
    appendFileSync(process.env.GITHUB_ENV, `CHROME_PATH=${chromePath}\n`, "utf8");
  }
} else {
  console.log("Chrome executable not found; Playwright browser install fallback remains enabled.");
}
