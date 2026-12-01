import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(import.meta.dirname, "..");

it("installs the tarball in a clean project and audits the fixture", async () => {
  const { stdout } = await execFileAsync(
    "node",
    [path.join(ROOT, "scripts", "ci", "pack-smoke.mjs")],
    {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 720000,
      env: {
        ...process.env,
        NO_COLOR: "1",
        npm_config_cache: path.join(ROOT, ".tmp-npm-cache-package-smoke-test"),
        WQG_PACK_SMOKE_KEEP_DIST: "true"
      }
    }
  );

  expect(stdout).toContain("Pack smoke completed.");
}, 720000);
