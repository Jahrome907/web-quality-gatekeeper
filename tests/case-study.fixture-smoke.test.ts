import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = path.join("scripts", "case-study", "run-fixture-case-study.mjs");
const CLI_ENTRY_FRAGMENT = "src/cli.ts";

describe("fixture case-study happy path", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
    tempDirs.length = 0;
  });

  it("runs the scripted fixture path and writes a provenance manifest", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "wqg-case-fixture-"));
    tempDirs.push(outDir);

    const { stdout } = await execFileAsync("node", [SCRIPT_PATH, "--out-dir", outDir], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 120000
    });

    expect(stdout).toContain("Fixture case study completed");
    expect(existsSync(path.join(outDir, "artifacts", "report.html"))).toBe(true);
    expect(existsSync(path.join(outDir, "artifacts", "summary.v2.json"))).toBe(true);
    expect(existsSync(path.join(outDir, "fixture-provenance.json"))).toBe(true);

    const manifest = JSON.parse(
      await readFile(path.join(outDir, "fixture-provenance.json"), "utf8")
    ) as {
      kind: string;
      command: string;
      source: { type: string; configPath: string };
      environment: {
        nodeVersion: string;
        nodeEngine: { ok: boolean; message: string };
      };
      outputs: {
        reportPath: string;
        summaryV2Path: string;
        lighthousePath: string | null;
        actionPlanPath: string;
        prRiskLedgerPath: string;
        prRiskLedgerMarkdownPath: string;
        screenshotPath: string;
      };
      result: { overallStatus: string };
    };

    expect(manifest.kind).toBe("fixture-case-study-run");
    expect(manifest.command).toContain(CLI_ENTRY_FRAGMENT);
    expect(manifest.command).toContain("npx tsx src/cli.ts audit http://127.0.0.1:");
    expect(manifest.command).not.toContain("node_modules");
    expect(manifest.command).not.toContain(".cmd");
    expect(manifest.command).not.toContain(process.cwd());
    expect(manifest.command).not.toContain("\\");
    expect(manifest.source.type).toBe("local-fixture");
    expect(manifest.source.configPath).toBe("tests/fixtures/integration-config.json");
    expect(manifest.environment.nodeVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof manifest.environment.nodeEngine.ok).toBe("boolean");
    expect(manifest.environment.nodeEngine.message).toContain("Node.js");
    expect(Object.values(manifest.outputs).filter(Boolean)).toSatisfy((values: unknown[]) =>
      values.every((value) => typeof value === "string" && !value.includes("\\"))
    );
    expect(manifest.outputs.reportPath).toContain("report.html");
    expect(manifest.outputs.summaryV2Path).toContain("summary.v2.json");
    if (manifest.outputs.lighthousePath) {
      expect(existsSync(path.join(process.cwd(), manifest.outputs.lighthousePath))).toBe(true);
    }
    expect(manifest.outputs.actionPlanPath).toContain("action-plan.md");
    expect(existsSync(path.join(process.cwd(), manifest.outputs.actionPlanPath))).toBe(true);
    expect(manifest.outputs.prRiskLedgerPath).toContain("pr-risk-ledger.json");
    expect(existsSync(path.join(process.cwd(), manifest.outputs.prRiskLedgerPath))).toBe(true);
    expect(manifest.outputs.prRiskLedgerMarkdownPath).toContain("pr-risk-ledger.md");
    expect(existsSync(path.join(process.cwd(), manifest.outputs.prRiskLedgerMarkdownPath))).toBe(
      true
    );
    expect(manifest.outputs.screenshotPath).toContain("screenshots");
    expect(existsSync(path.join(process.cwd(), manifest.outputs.screenshotPath))).toBe(true);
    expect(manifest.result.overallStatus).toBe("pass");
  }, 120000);

  it("fails fast for malformed --out-dir usage", async () => {
    await expect(
      execFileAsync("node", [SCRIPT_PATH, "--out-dir"], {
        cwd: process.cwd(),
        encoding: "utf8"
      })
    ).rejects.toMatchObject({
      code: 2,
      stderr: expect.stringContaining("Missing value for --out-dir")
    });
  });

  // Recreate a missing build without moving files another test or developer may be using.
  async function runWithoutBuiltCli(preferDist: boolean) {
    const root = await mkdtemp(path.join(tmpdir(), "wqg-case-cli-"));
    tempDirs.push(root);
    await cp("scripts", path.join(root, "scripts"), { recursive: true });
    await copyFile("package.json", path.join(root, "package.json"));

    if (preferDist) {
      // Forced dist must fail even when the local tsx fallback is present.
      const tsx = path.join(
        "node_modules",
        ".bin",
        process.platform === "win32" ? "tsx.cmd" : "tsx"
      );
      await mkdir(path.join(root, path.dirname(tsx)), { recursive: true });
      await copyFile(tsx, path.join(root, tsx));
    }

    return execFileAsync("node", [SCRIPT_PATH], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, WQG_CASE_STUDY_USE_DIST: String(preferDist) }
    });
  }

  it("fails with an actionable error when WQG_CASE_STUDY_USE_DIST=true and dist CLI is missing", async () => {
    await expect(runWithoutBuiltCli(true)).rejects.toMatchObject({
      stderr: expect.stringContaining("WQG_CASE_STUDY_USE_DIST=true requires a built CLI")
    });
  });

  it("fails with an actionable error when neither tsx nor dist CLI is available", async () => {
    await expect(runWithoutBuiltCli(false)).rejects.toMatchObject({
      stderr: expect.stringContaining("Unable to locate a runnable CLI")
    });
  });
});
