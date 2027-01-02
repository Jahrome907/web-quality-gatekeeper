import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatSummaryAsMarkdown } from "../src/report/markdown.js";

const { mockLoadConfig, mockRunAxeScan, mockRunLighthouseAudit, mockCaptureScreenshots } =
  vi.hoisted(() => ({
    mockLoadConfig: vi.fn(),
    mockRunAxeScan: vi.fn(),
    mockRunLighthouseAudit: vi.fn(),
    mockCaptureScreenshots: vi.fn()
  }));

vi.mock("../src/config/loadConfig.js", () => ({
  loadConfig: mockLoadConfig
}));
vi.mock("../src/runner/playwright.js", () => ({
  loadPlaywright: vi.fn(),
  runPlaywrightLifecycle: async (
    url: string,
    _config: unknown,
    _logger: unknown,
    _auth: unknown,
    _browserOptions: unknown,
    callback: (value: {
      page: object;
      runtimeSignals: { snapshot: () => object };
      resolvedUrl: string;
      resolvedHostResolverRules: null;
    }) => Promise<unknown>
  ) =>
    callback({
      page: {},
      runtimeSignals: {
        snapshot: () => ({
          console: { total: 0, errorCount: 0, warningCount: 0, dropped: 0, messages: [] },
          jsErrors: { total: 0, dropped: 0, errors: [] },
          network: {
            totalRequests: 0,
            failedRequests: 0,
            transferSizeBytes: 0,
            resourceTypeBreakdown: {}
          }
        })
      },
      resolvedUrl: url,
      resolvedHostResolverRules: null
    }),
  captureScreenshots: mockCaptureScreenshots,
  resolveUrl: (baseUrl: string, shotPath: string) =>
    shotPath === "@target" ? baseUrl : new URL(shotPath, baseUrl).toString()
}));
vi.mock("../src/runner/axe.js", () => ({
  runAxeScan: mockRunAxeScan
}));
vi.mock("../src/runner/lighthouse.js", () => ({
  loadLighthouse: vi.fn(),
  runLighthouseAudit: mockRunLighthouseAudit
}));

const roots: string[] = [];

function config(overrides: Record<string, unknown> = {}) {
  return {
    retries: { count: 1, delayMs: 0 },
    timeouts: { navigationMs: 1000, actionMs: 1000, waitAfterLoadMs: 0 },
    playwright: {
      viewport: { width: 1280, height: 720 },
      userAgent: "wqg-test",
      locale: "en-US",
      colorScheme: "light"
    },
    screenshots: [{ name: "home", path: "/", fullPage: true }],
    lighthouse: {
      budgets: { performance: 0.8, lcpMs: 2500, cls: 0.1, tbtMs: 200 },
      formFactor: "desktop"
    },
    visual: { threshold: 0.01 },
    toggles: { a11y: true, perf: true, visual: false },
    ...overrides
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mockRunAxeScan.mockImplementation(async (_page: object, targetOutDir: string) => {
    const reportPath = path.join(targetOutDir, "axe.json");
    await writeFile(reportPath, "axe", "utf8");
    return {
      violations: 0,
      countsByImpact: { critical: 0, serious: 0, moderate: 0, minor: 0 },
      details: [],
      metadata: { totalViolations: 0, keptViolations: 0, droppedViolations: 0, droppedNodes: 0 },
      reportPath
    };
  });
  mockRunLighthouseAudit.mockImplementation(async (_url: string, targetOutDir: string) => {
    const reportPath = path.join(targetOutDir, "lighthouse.json");
    await writeFile(reportPath, "lighthouse", "utf8");
    return {
      metrics: { performanceScore: 0.9, lcpMs: 1000, cls: 0.01, tbtMs: 10 },
      budgets: { performance: 0.8, lcpMs: 2500, cls: 0.1, tbtMs: 200 },
      budgetResults: { performance: true, lcp: true, cls: true, tbt: true },
      reportPath,
      categoryScores: { performance: 0.9, accessibility: 0.9, bestPractices: 0.9, seo: 0.9 },
      extendedMetrics: { fcpMs: 100, speedIndexMs: 100, ttiMs: 100, ttfbMs: 100 },
      opportunities: []
    };
  });
  mockCaptureScreenshots.mockImplementation(
    async (_page: object, url: string, _config: object, screenshotDir: string) => {
      await mkdir(screenshotDir, { recursive: true });
      const screenshotPath = path.join(screenshotDir, "home.png");
      const image = new PNG({ width: 1, height: 1 });
      image.data.fill(255);
      await writeFile(screenshotPath, PNG.sync.write(image));
      return [{ name: "home", path: screenshotPath, url, fullPage: true }];
    }
  );
});

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("output bundle orchestration", () => {
  it("relaxes measured visual changes but fails when a baseline cannot be verified", async () => {
    const root = await mkdtemp(path.join(process.cwd(), ".tmp-output-orchestration-"));
    roots.push(root);
    const out = path.join(root, "artifacts");
    const baselineDir = path.join(root, "baselines");
    const { runAudit } = await import("../src/index.js");
    mockLoadConfig.mockResolvedValue(
      config({ toggles: { a11y: false, perf: false, visual: true }, trends: { enabled: true } })
    );
    const audit = (setBaseline = false) =>
      runAudit("http://127.0.0.1:4173/", {
        config: "ignored.json",
        out,
        baselineDir,
        setBaseline,
        failOnA11y: true,
        failOnPerf: true,
        failOnVisual: false,
        verbose: false,
        allowInternalTargets: true
      });

    await mkdir(baselineDir);
    const baseline = path.join(baselineDir, "home.png");
    const image = new PNG({ width: 1, height: 1 });
    image.data.set([0, 0, 0, 255]);
    await writeFile(baseline, PNG.sync.write(image));
    const measured = await audit();
    expect(measured.exitCode).toBe(0);
    expect(measured.summary.visual?.results[0]?.mismatchRatio).toBe(1);
    expect(measured.summary.steps.visual).toBe("pass");
    const relaxed = formatSummaryAsMarkdown(measured.summaryV2);
    expect.soft(relaxed).toContain("**Visual gate failed**: no");
    expect(relaxed).toContain("**Max mismatch ratio**: 1");
    expect.soft(formatSummaryAsMarkdown(measured.summary)).toContain("| Failed | no |");

    // The first run backfilled the manifest. A replacement PNG must not be approved implicitly.
    image.data.fill(255);
    await writeFile(baseline, PNG.sync.write(image));
    const skipped = await audit();
    expect(skipped.exitCode).toBe(1);
    expect(skipped.summary.steps.visual).toBe("fail");
    expect(skipped.summaryV2.pages[0]?.steps.visual).toBe("fail");
    expect(skipped.summaryV2.rollup.failedPages).toBe(1);
    expect(skipped.summary.visual?.results[0]).toMatchObject({
      diffPath: null,
      mismatchRatio: null
    });
    expect(existsSync(path.join(out, "diffs/home.png"))).toBe(false);
    expect(await readFile(path.join(out, "report.html"), "utf8")).toContain("Baseline integrity");
    expect(await readFile(path.join(out, "action-plan.md"), "utf8")).toMatch(/baseline integrity/i);
    const ledger = await readFile(path.join(out, "pr-risk-ledger.json"), "utf8");
    expect(ledger).toMatch(/baseline integrity/i);
    expect(ledger).not.toContain("Visual regression threshold exceeded");
    expect.soft(skipped.summaryV2.pages[0]?.metrics.maxMismatchRatio).toBeNull();
    expect.soft(skipped.summaryV2.trend.pages[0]?.maxMismatchRatio).toEqual({
      current: null,
      previous: 1,
      delta: null
    });
    const report = formatSummaryAsMarkdown(skipped.summaryV2);
    expect(report).toContain("**Visual gate failed**: yes");
    expect.soft(report).toContain("**Max mismatch ratio**: n/a");
    expect.soft(report).toContain("| home | skipped \\(baseline integrity\\) |");

    const updated = await audit(true);
    expect.soft(updated.summaryV2.pages[0]?.metrics.maxMismatchRatio).toBeNull();
    const identical = await audit();
    expect(identical.summaryV2.pages[0]?.metrics.maxMismatchRatio).toBe(0);
    expect.soft(identical.summaryV2.trend.pages[0]?.maxMismatchRatio.delta).toBeNull();
    await writeFile(path.join(baselineDir, "baseline-manifest.json"), "{");
    const corrupt = await audit();
    expect(corrupt.exitCode).toBe(1);
    expect(corrupt.summaryV2.trend.insights.map(({ id }) => id)).not.toContain(
      "trend:visual-regression"
    );
  });

  it("replaces baselines only after every page succeeds", async () => {
    const root = await mkdtemp(path.join(process.cwd(), ".tmp-output-orchestration-"));
    roots.push(root);
    const baselineDir = path.join(root, "baselines");
    const { runAudit } = await import("../src/index.js");
    mockLoadConfig.mockResolvedValue(
      config({
        toggles: { a11y: false, perf: false, visual: true },
        urls: [
          { name: "first", url: "http://127.0.0.1:4173/first" },
          { name: "second", url: "http://127.0.0.1:4173/second" }
        ]
      })
    );
    const approve = () =>
      runAudit(undefined, {
        config: "ignored.json",
        out: path.join(root, "artifacts"),
        baselineDir,
        setBaseline: true,
        failOnA11y: true,
        failOnPerf: true,
        failOnVisual: true,
        verbose: false,
        allowInternalTargets: true
      });
    const readBaselines = async () => {
      const files = (await readdir(baselineDir, { recursive: true })).filter((file) =>
        path.extname(file)
      );
      return Promise.all(
        files
          .sort()
          .map(async (file) => [file, await readFile(path.join(baselineDir, file), "hex")])
      );
    };

    await approve();
    const approved = await readBaselines();
    expect(approved).toHaveLength(4);

    const image = new PNG({ width: 1, height: 1 });
    image.data.set([0, 0, 0, 255]);
    let secondPageFails = true;
    mockCaptureScreenshots.mockImplementation(
      async (_page: object, url: string, _config: object, screenshotDir: string) => {
        if (secondPageFails && url.endsWith("/second")) throw new Error("second page failed");
        await mkdir(screenshotDir, { recursive: true });
        const screenshotPath = path.join(screenshotDir, "home.png");
        await writeFile(screenshotPath, PNG.sync.write(image));
        return [{ name: "home", path: screenshotPath, url, fullPage: true }];
      }
    );
    await expect(approve()).rejects.toThrow("second page failed");
    expect(await readBaselines()).toEqual(approved);

    secondPageFails = false;
    await approve();
    const replaced = await readBaselines();
    expect(replaced.map(([file]) => file)).toEqual(approved.map(([file]) => file));
    replaced.forEach(([, content], index) => expect(content).not.toBe(approved[index]?.[1]));
  });

  it("publishes only current targets and enabled-check evidence with final output paths", async () => {
    const root = await mkdtemp(path.join(process.cwd(), ".tmp-output-orchestration-"));
    roots.push(root);
    const outDir = path.join(root, "artifacts");
    const baselineDir = path.join(root, "baselines");
    const { runAudit } = await import("../src/index.js");

    mockLoadConfig.mockResolvedValue(
      config({
        urls: [
          { name: "first", url: "http://127.0.0.1:4173/first" },
          { name: "second", url: "http://127.0.0.1:4173/second" }
        ]
      })
    );
    await runAudit(undefined, {
      config: "ignored.json",
      out: outDir,
      baselineDir,
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false,
      allowInternalTargets: true
    });

    const firstSummary = JSON.parse(
      await readFile(path.join(outDir, "summary.v2.json"), "utf8")
    ) as {
      pages: Array<{
        artifacts: { summary: string; summaryV2: string; report: string };
        details: { screenshots: Array<{ path: string }> };
      }>;
    };
    expect(firstSummary.pages.map((page) => page.artifacts.summary)).toEqual([
      "pages/01-first/summary.json",
      "pages/02-second/summary.json"
    ]);
    expect(firstSummary.pages.map((page) => page.details.screenshots[0]?.path)).toEqual([
      "pages/01-first/screenshots/home.png",
      "pages/02-second/screenshots/home.png"
    ]);
    for (const { artifacts, details } of firstSummary.pages) {
      expect(existsSync(path.join(outDir, artifacts.summary))).toBe(true);
      expect(existsSync(path.join(outDir, artifacts.report))).toBe(true);
      const detailFile = await readFile(path.join(outDir, artifacts.summaryV2), "utf8");
      expect(JSON.parse(detailFile)).toEqual(details);
    }
    const firstPageReportPath = path.join(outDir, "pages", "01-first", "report.html");
    const firstPageReport = await readFile(firstPageReportPath, "utf8");
    const screenshotReference = firstPageReport.match(
      /<img src="([^"]+)" alt="home Playwright screenshot"/
    );
    expect(screenshotReference?.[1]).toBe("screenshots/home.png");
    expect(
      existsSync(path.resolve(path.dirname(firstPageReportPath), screenshotReference?.[1] ?? ""))
    ).toBe(true);

    mockLoadConfig.mockResolvedValue(
      config({ toggles: { a11y: false, perf: false, visual: false } })
    );
    await runAudit("http://127.0.0.1:4173/current", {
      config: "ignored.json",
      out: outDir,
      baselineDir,
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false,
      allowInternalTargets: true
    });

    const currentSummary = JSON.parse(
      await readFile(path.join(outDir, "summary.v2.json"), "utf8")
    ) as {
      mode: string;
      pages: Array<{ details: { screenshots: Array<{ path: string }> } }>;
    };
    expect(currentSummary.mode).toBe("single");
    expect(currentSummary.pages[0]?.details.screenshots[0]?.path).toBe("screenshots/home.png");
    expect(existsSync(path.join(outDir, "pages", "01-first", "summary.json"))).toBe(false);
    expect(existsSync(path.join(outDir, "pages", "02-second", "screenshots", "home.png"))).toBe(
      false
    );
    expect(existsSync(path.join(outDir, "axe.json"))).toBe(false);
    expect(existsSync(path.join(outDir, "lighthouse.json"))).toBe(false);
    expect(existsSync(path.join(outDir, "screenshots", "home.png"))).toBe(true);
  });
});
