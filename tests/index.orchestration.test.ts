import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RuntimeSignalSummary } from "../src/runner/playwright.js";
import type { Summary, SummaryV2 } from "../src/report/summary.js";

const { mockLookup } = vi.hoisted(() => ({
  mockLookup: vi.fn()
}));
const mockLoadConfig = vi.fn();
const mockLoadPlaywright = vi.fn();
const mockLoadLighthouse = vi.fn();
const mockOpenPage = vi.fn();
const mockRunPlaywrightLifecycle = vi.fn();
const mockCaptureScreenshots = vi.fn();
const mockRunAxeScan = vi.fn();
const mockRunLighthouseAudit = vi.fn();
const mockRunVisualDiff = vi.fn();
const mockBuildSummary = vi.fn();
const mockBuildSummaryV2 = vi.fn();
const mockBuildHtmlReport = vi.fn();
const mockEnsureDir = vi.fn();
const mockCopyFileSafe = vi.fn();
const mockMkdtemp = vi.fn();
const mockRm = vi.fn();
const mockWriteJson = vi.fn();
const mockWriteText = vi.fn();
const mockValidateOutputDirectory = vi.fn();
const mockPrepareOutputBundle = vi.fn();
const mockValidatePreservedOutputDirectory = vi.fn();
const mockPathExists = vi.fn();

vi.mock("../src/config/loadConfig.js", () => ({
  loadConfig: mockLoadConfig
}));
vi.mock("../src/runner/playwright.js", () => ({
  loadPlaywright: mockLoadPlaywright,
  openPage: mockOpenPage,
  runPlaywrightLifecycle: mockRunPlaywrightLifecycle,
  captureScreenshots: mockCaptureScreenshots,
  resolveUrl: (baseUrl: string, shotPath: string) =>
    shotPath === "@target" ? baseUrl : new URL(shotPath, baseUrl).toString()
}));
vi.mock("../src/runner/axe.js", () => ({
  runAxeScan: mockRunAxeScan
}));
vi.mock("../src/runner/lighthouse.js", () => ({
  loadLighthouse: mockLoadLighthouse,
  runLighthouseAudit: mockRunLighthouseAudit
}));
vi.mock("../src/runner/visualDiff.js", () => ({
  runVisualDiff: mockRunVisualDiff
}));
vi.mock(import("../src/report/summary.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  buildSummary: mockBuildSummary,
  buildSummaryV2: mockBuildSummaryV2
}));
vi.mock("../src/report/html.js", () => ({
  buildHtmlReport: mockBuildHtmlReport
}));
vi.mock("../src/utils/fs.js", () => ({
  ensureDir: mockEnsureDir,
  copyFileSafe: mockCopyFileSafe,
  validateResolvedPathWithinBase: vi.fn(),
  writeJson: mockWriteJson,
  writeText: mockWriteText,
  validateOutputDirectory: mockValidateOutputDirectory,
  pathExists: mockPathExists
}));
vi.mock("../src/audit/outputBundle.js", () => ({
  prepareOutputBundle: mockPrepareOutputBundle,
  validatePreservedOutputDirectory: mockValidatePreservedOutputDirectory
}));
vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual("node:fs/promises");
  return { ...actual, mkdtemp: mockMkdtemp, rm: mockRm };
});
vi.mock("node:dns/promises", () => ({
  lookup: mockLookup
}));

function createRuntimeSignals(): RuntimeSignalSummary {
  return {
    console: {
      total: 3,
      errorCount: 1,
      warningCount: 1,
      dropped: 0,
      messages: [
        {
          type: "error",
          text: "Boom",
          location: "https://example.com/app.js:1:1"
        }
      ]
    },
    jsErrors: {
      total: 1,
      dropped: 0,
      errors: [
        {
          message: "ReferenceError",
          stack: "stack"
        }
      ]
    },
    network: {
      totalRequests: 10,
      failedRequests: 1,
      transferSizeBytes: 1024,
      resourceTypeBreakdown: {
        document: 1,
        script: 9
      }
    }
  };
}

function createSummary(overallStatus: "pass" | "fail"): Summary {
  return {
    $schema:
      "https://raw.githubusercontent.com/Jahrome907/web-quality-gatekeeper/v1/schemas/summary.v1.json",
    schemaVersion: "1.1.0",
    toolVersion: "3.0.0",
    overallStatus,
    url: "https://example.com",
    startedAt: "2026-02-08T00:00:00.000Z",
    durationMs: 1000,
    steps: {
      playwright: "pass",
      a11y: "pass",
      perf: "pass",
      visual: "pass"
    },
    artifacts: {
      summary: "summary.json",
      report: "report.html",
      axe: "axe.json",
      lighthouse: "lighthouse.json",
      screenshotsDir: "screenshots",
      diffsDir: "diffs",
      baselineDir: "../baselines"
    },
    screenshots: [],
    a11y: null,
    performance: null,
    visual: null
  };
}

function createSummaryV2(overallStatus: "pass" | "fail"): SummaryV2 {
  return {
    ...createSummary(overallStatus),
    $schema:
      "https://raw.githubusercontent.com/Jahrome907/web-quality-gatekeeper/v2/schemas/summary.v2.json",
    schemaVersion: "2.3.0",
    artifacts: {
      ...createSummary(overallStatus).artifacts,
      summaryV2: "summary.v2.json"
    },
    runtimeSignals: createRuntimeSignals()
  };
}

function createFullConfig() {
  return {
    retries: { count: 2, delayMs: 50 },
    toggles: { a11y: true, perf: true, visual: true },
    visual: {
      threshold: 0.01,
      pixelmatch: { includeAA: true, threshold: 0.2 },
      ignoreRegions: [{ x: 5, y: 5, width: 10, height: 10 }]
    }
  };
}

function isCiLike(): boolean {
  const values = [process.env.CI, process.env.GITHUB_ACTIONS];
  return values.some((value) =>
    ["1", "true", "yes", "on"].includes(`${value ?? ""}`.toLowerCase())
  );
}

describe("runAudit orchestration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mockLookup.mockResolvedValue([{ address: "203.0.113.10", family: 4 }]);
    mockBuildHtmlReport.mockReturnValue("<html>report</html>");
    mockBuildSummary.mockImplementation((params) => ({
      ...createSummary("pass"),
      url: params.url,
      artifacts: params.artifacts
    }));
    mockBuildSummaryV2.mockImplementation((params) => ({
      ...createSummaryV2("pass"),
      url: params.url,
      artifacts: params.artifacts,
      runtimeSignals: params.runtimeSignals
    }));
    mockRunPlaywrightLifecycle.mockImplementation(
      async (url, config, logger, auth, browserOptions, run) => {
        const opened = await mockOpenPage(url, config, logger, auth, browserOptions);
        try {
          return await run(opened);
        } finally {
          await opened.browser.close();
        }
      }
    );
    mockMkdtemp.mockResolvedValue(
      path.resolve(process.cwd(), "artifacts", ".wqg-playwright-attempt-test")
    );
    mockRm.mockResolvedValue(undefined);
    mockCopyFileSafe.mockResolvedValue(undefined);
    mockPathExists.mockResolvedValue(false);
    mockPrepareOutputBundle.mockImplementation(async (outDir: string) => ({
      stagingDir: outDir,
      runId: "test-run",
      complete: vi.fn().mockResolvedValue(undefined),
      abort: vi.fn().mockResolvedValue(undefined)
    }));
  });

  it.each(["retry", "fatal"])(
    "does not promote artifacts before final lifecycle acceptance: %s",
    async (outcome) => {
      const outDir = path.resolve(process.cwd(), "artifacts");
      const firstDir = path.join(outDir, ".wqg-playwright-attempt-first");
      const finalDir = path.join(outDir, ".wqg-playwright-attempt-final");
      mockMkdtemp.mockResolvedValueOnce(firstDir).mockResolvedValueOnce(finalDir);
      mockLoadConfig.mockResolvedValue({
        ...createFullConfig(),
        toggles: { a11y: true, perf: false, visual: false }
      });
      const opened = {
        browser: { close: vi.fn() },
        page: {},
        resolvedUrl: "https://example.com/",
        resolvedHostResolverRules: null,
        runtimeSignals: { snapshot: () => createRuntimeSignals() }
      };
      mockRunAxeScan.mockImplementation(async (_page, dir) => ({
        violations: 0,
        countsByImpact: {},
        details: [],
        reportPath: path.join(dir, "axe.json")
      }));
      mockCaptureScreenshots.mockImplementation(async (_page, _url, _config, dir) => [
        {
          name: "home",
          path: path.join(dir, "home.png"),
          url: "https://example.com/",
          fullPage: true
        }
      ]);
      mockRunPlaywrightLifecycle.mockImplementation(
        async (_url, _config, _logger, _auth, _options, run) => {
          await run(opened);
          expect(mockCopyFileSafe).not.toHaveBeenCalled();
          if (outcome === "fatal") throw new Error("final request policy failure");
          return run(opened);
        }
      );
      const { runAudit } = await import("../src/index.js");
      const result = runAudit("https://example.com", {
        config: "configs/default.json",
        out: "artifacts",
        baselineDir: "baselines",
        setBaseline: false,
        failOnA11y: true,
        failOnPerf: true,
        failOnVisual: true,
        verbose: false
      });
      if (outcome === "fatal") {
        await expect(result).rejects.toThrow("final request policy failure");
        expect(mockCopyFileSafe).not.toHaveBeenCalled();
        expect(mockBuildSummary).not.toHaveBeenCalled();
      } else {
        await result;
        expect(mockCopyFileSafe.mock.calls).toEqual([
          [path.join(finalDir, "axe.json"), path.join(outDir, "axe.json")],
          [
            path.join(finalDir, "screenshots", "home.png"),
            path.join(outDir, "screenshots", "home.png")
          ]
        ]);
        expect(mockRm).toHaveBeenCalledWith(finalDir, { recursive: true, force: true });
      }
      expect(mockRm).toHaveBeenCalledWith(firstDir, { recursive: true, force: true });
      expect(mockRunLighthouseAudit).not.toHaveBeenCalled();
      expect(mockRunVisualDiff).not.toHaveBeenCalled();
    }
  );

  it("treats GitHub Actions as sensitive mode when CI is explicitly false", async () => {
    const previousCi = process.env.CI;
    const previousGithubActions = process.env.GITHUB_ACTIONS;
    process.env.CI = "false";
    process.env.GITHUB_ACTIONS = "true";
    mockLoadConfig.mockResolvedValue({
      ...createFullConfig(),
      urls: [{ name: "local", url: "http://127.0.0.1:4173" }]
    });

    try {
      const { runAudit } = await import("../src/index.js");
      await expect(
        runAudit(undefined, {
          config: "configs/default.json",
          out: "artifacts",
          baselineDir: "baselines",
          setBaseline: false,
          failOnA11y: true,
          failOnPerf: true,
          failOnVisual: true,
          verbose: false
        })
      ).rejects.toThrow("Blocked internal target");
    } finally {
      if (previousCi === undefined) {
        delete process.env.CI;
      } else {
        process.env.CI = previousCi;
      }
      if (previousGithubActions === undefined) {
        delete process.env.GITHUB_ACTIONS;
      } else {
        process.env.GITHUB_ACTIONS = previousGithubActions;
      }
    }

    expect(mockOpenPage).not.toHaveBeenCalled();
  });

  it("rejects removed native engine environment requests before opening a browser", async () => {
    const previousEngine = process.env.WQG_VISUAL_DIFF_ENGINE;
    process.env.WQG_VISUAL_DIFF_ENGINE = "native-rust";

    try {
      const { runAudit } = await import("../src/index.js");
      await expect(
        runAudit("https://example.com", {
          config: "configs/default.json",
          out: "artifacts",
          baselineDir: "baselines",
          setBaseline: false,
          failOnA11y: true,
          failOnPerf: true,
          failOnVisual: true,
          verbose: false
        })
      ).rejects.toThrow('WQG_VISUAL_DIFF_ENGINE="native-rust" is no longer supported.');
    } finally {
      if (previousEngine === undefined) {
        delete process.env.WQG_VISUAL_DIFF_ENGINE;
      } else {
        process.env.WQG_VISUAL_DIFF_ENGINE = previousEngine;
      }
    }

    expect(mockLoadConfig).not.toHaveBeenCalled();
    expect(mockOpenPage).not.toHaveBeenCalled();
  });

  it("runs all enabled checks, rewrites paths, and writes both summary versions", async () => {
    const outDir = path.resolve(process.cwd(), "artifacts");
    const baselineDir = path.resolve(process.cwd(), "baselines");
    let browserClosed = false;
    const close = vi.fn(() => {
      browserClosed = true;
    });

    mockLoadConfig.mockResolvedValue(createFullConfig());
    mockOpenPage.mockResolvedValue({
      browser: { close },
      page: {},
      runtimeSignals: {
        snapshot: vi.fn(() => {
          const signals = createRuntimeSignals();
          if (browserClosed) signals.network.failedRequests = 999;
          return signals;
        })
      },
      resolvedUrl: "https://www.example.com/",
      resolvedHostResolverRules: "MAP www.example.com 203.0.113.11"
    });
    mockCaptureScreenshots.mockImplementation(
      async (_page, _url, _config, attemptScreenshotsDir) => [
        {
          name: "home",
          path: path.join(attemptScreenshotsDir, "home.png"),
          url: "https://example.com/",
          fullPage: true
        }
      ]
    );
    mockRunAxeScan.mockImplementation(async (_page, attemptDir) => ({
      violations: 1,
      countsByImpact: { critical: 1, serious: 0, moderate: 0, minor: 0 },
      reportPath: path.join(attemptDir, "axe.json"),
      details: [],
      metadata: {
        totalViolations: 1,
        keptViolations: 1,
        droppedViolations: 0,
        droppedNodes: 0
      }
    }));
    mockRunLighthouseAudit.mockResolvedValue({
      metrics: { performanceScore: 0.95, lcpMs: 1000, cls: 0.01, tbtMs: 50 },
      budgets: { performance: 0.9, lcpMs: 2500, cls: 0.1, tbtMs: 200 },
      budgetResults: { performance: true, lcp: true, cls: true, tbt: true },
      reportPath: path.join(outDir, "lighthouse.json"),
      categoryScores: { performance: 0.95, accessibility: 0.9, bestPractices: 0.9, seo: 0.9 },
      extendedMetrics: { fcpMs: 900, speedIndexMs: 1200, ttiMs: 1500, ttfbMs: 90 },
      opportunities: []
    });
    mockRunVisualDiff.mockResolvedValue({
      results: [
        {
          name: "home",
          currentPath: path.join(outDir, "screenshots", "home.png"),
          baselinePath: path.join(baselineDir, "home.png"),
          diffPath: path.join(outDir, "diffs", "home.png"),
          mismatchRatio: 0,
          status: "diffed"
        }
      ],
      threshold: 0.01,
      failed: false,
      maxMismatchRatio: 0
    });
    mockBuildSummaryV2.mockImplementation((params) => ({
      ...createSummaryV2("pass"),
      url: params.url,
      performance: params.performance,
      runtimeSignals: params.runtimeSignals,
      artifacts: params.artifacts
    }));

    const { runAudit } = await import("../src/index.js");
    const result = await runAudit("https://example.com", {
      config: "configs/default.json",
      out: "artifacts",
      baselineDir: "baselines",
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false,
      format: "html",
      auth: null
    });

    expect(result.exitCode).toBe(0);
    expect(mockValidateOutputDirectory).toHaveBeenCalledTimes(8);
    expect(mockValidateOutputDirectory).toHaveBeenCalledWith(outDir);
    expect(mockValidateOutputDirectory).toHaveBeenCalledWith(baselineDir);
    expect(mockValidateOutputDirectory).toHaveBeenCalledWith(path.join(outDir, "screenshots"));
    expect(mockValidateOutputDirectory).toHaveBeenCalledWith(path.join(outDir, "diffs"));
    expect(mockRunAxeScan).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining(".wqg-playwright-attempt-"),
      expect.anything(),
      expect.anything()
    );
    expect(mockRunLighthouseAudit).toHaveBeenCalledTimes(1);
    expect(mockLoadPlaywright).toHaveBeenCalledBefore(mockPrepareOutputBundle);
    expect(mockLoadLighthouse).toHaveBeenCalledBefore(mockPrepareOutputBundle);
    expect(mockRunLighthouseAudit).toHaveBeenCalledWith(
      "https://www.example.com/",
      outDir,
      expect.any(Object),
      expect.anything(),
      null,
      expect.objectContaining({
        hostResolverRules: "MAP www.example.com 203.0.113.11",
        targetPolicy: expect.objectContaining({
          allowInternalTargets: false,
          blockInternalTargets: isCiLike()
        })
      })
    );
    expect(mockRunVisualDiff).toHaveBeenCalledTimes(1);
    expect(mockRunVisualDiff).toHaveBeenCalledWith(
      expect.any(Array),
      baselineDir,
      path.join(outDir, "diffs"),
      false,
      0.01,
      expect.anything(),
      {
        pixelmatch: { includeAA: true, threshold: 0.2 },
        ignoreRegions: [{ x: 5, y: 5, width: 10, height: 10 }]
      }
    );
    expect(close).toHaveBeenCalledTimes(1);

    expect(mockWriteJson).toHaveBeenCalledWith(path.join(outDir, "summary.json"), result.summary);
    expect(mockWriteJson).toHaveBeenCalledWith(
      path.join(outDir, "summary.v2.json"),
      expect.objectContaining({
        schemaVersion: "2.3.0",
        mode: "single",
        overallStatus: "pass",
        pages: expect.any(Array)
      })
    );
    expect(mockWriteText).toHaveBeenCalledWith(
      path.join(outDir, "report.html"),
      "<html>report</html>"
    );
    const writes = [...mockWriteJson.mock.calls, ...mockWriteText.mock.calls];
    for (const artifact of ["summary.json", "summary.v2.json", "report.html"]) {
      expect(writes.filter(([file]) => file === path.join(outDir, artifact))).toHaveLength(1);
    }
    expect(mockBuildHtmlReport).toHaveBeenCalledOnce();

    const summaryArgs = mockBuildSummary.mock.calls[0]![0];
    expect(summaryArgs.url).toBe("https://www.example.com/");
    expect(summaryArgs.screenshots[0].path).toBe("screenshots/home.png");
    expect(summaryArgs.a11y.reportPath).toBe("axe.json");
    expect(summaryArgs.performance.reportPath).toBe("lighthouse.json");
    expect(summaryArgs.visual.results[0].currentPath).toBe("screenshots/home.png");
    expect(summaryArgs.visual.results[0].baselinePath).toBe("../baselines/home.png");
    expect(summaryArgs.visual.results[0].diffPath).toBe("diffs/home.png");
    expect(summaryArgs.artifacts.baselineDir).toBe("../baselines");

    const summaryV2Args = mockBuildSummaryV2.mock.calls[0]![0];
    expect(summaryV2Args.url).toBe("https://www.example.com/");
    expect(summaryV2Args.runtimeSignals).toEqual(createRuntimeSignals());
    expect(summaryV2Args.artifacts.summaryV2).toBe("summary.v2.json");

    const reportSummaryArg = mockBuildHtmlReport.mock.calls.at(-1)?.[0] as {
      kind: string;
      summary: {
        mode: string;
        primaryUrl: string;
        trend: { insights: unknown[] };
        pages: Array<{ url?: string; details?: SummaryV2 }>;
      };
    };
    expect(reportSummaryArg.kind).toBe("aggregate");
    expect(reportSummaryArg.summary.mode).toBe("single");
    expect(reportSummaryArg.summary.primaryUrl).toBe("https://www.example.com/");
    expect(reportSummaryArg.summary.pages[0]?.url).toBe("https://www.example.com/");
    expect(reportSummaryArg.summary.trend.insights).toEqual([]);
    expect(reportSummaryArg.summary.pages[0]?.details?.performance?.extendedMetrics?.fcpMs).toBe(
      900
    );
    expect(
      reportSummaryArg.summary.pages[0]?.details?.performance?.categoryScores?.performance
    ).toBe(0.95);
    expect(reportSummaryArg.summary.pages[0]?.details?.runtimeSignals).toEqual(
      createRuntimeSignals()
    );
  });

  it("skips disabled checks and passes null summaries", async () => {
    const close = vi.fn();
    mockLoadConfig.mockResolvedValue({
      toggles: { a11y: false, perf: false, visual: false },
      visual: { threshold: 0.01 }
    });
    mockOpenPage.mockResolvedValue({
      browser: { close },
      page: {},
      runtimeSignals: { snapshot: vi.fn().mockReturnValue(createRuntimeSignals()) },
      resolvedUrl: "https://example.com/",
      resolvedHostResolverRules: "MAP example.com 203.0.113.10"
    });
    mockCaptureScreenshots.mockImplementation(
      async (_page, _url, _config, attemptScreenshotsDir) => [
        {
          name: "home",
          path: path.join(attemptScreenshotsDir, "home.png"),
          url: "https://example.com/",
          fullPage: true
        }
      ]
    );

    const { runAudit } = await import("../src/index.js");
    await runAudit("https://example.com", {
      config: "configs/default.json",
      out: "artifacts",
      baselineDir: "baselines",
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false,
      auth: null
    });

    expect(mockRunAxeScan).not.toHaveBeenCalled();
    expect(mockLoadPlaywright).toHaveBeenCalledOnce();
    expect(mockLoadLighthouse).not.toHaveBeenCalled();
    expect(mockRunLighthouseAudit).not.toHaveBeenCalled();
    expect(mockRunVisualDiff).not.toHaveBeenCalled();
    const summaryArgs = mockBuildSummary.mock.calls[0]![0];
    expect(summaryArgs.a11y).toBeNull();
    expect(summaryArgs.performance).toBeNull();
    expect(summaryArgs.visual).toBeNull();
  });

  it("returns exitCode 1 when summary overallStatus is fail", async () => {
    const close = vi.fn();
    mockLoadConfig.mockResolvedValue({
      toggles: { a11y: false, perf: false, visual: false },
      visual: { threshold: 0.01 }
    });
    mockOpenPage.mockResolvedValue({
      browser: { close },
      page: {},
      runtimeSignals: { snapshot: vi.fn().mockReturnValue(createRuntimeSignals()) },
      resolvedUrl: "https://example.com/",
      resolvedHostResolverRules: "MAP example.com 203.0.113.10"
    });
    mockCaptureScreenshots.mockResolvedValue([]);
    mockBuildSummary.mockReturnValue(createSummary("fail"));

    const { runAudit } = await import("../src/index.js");
    const result = await runAudit("https://example.com", {
      config: "configs/default.json",
      out: "artifacts",
      baselineDir: "baselines",
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false,
      auth: null
    });

    expect(result.exitCode).toBe(1);
  });

  it("always closes the browser when a runner throws", async () => {
    const close = vi.fn();
    mockLoadConfig.mockResolvedValue({
      toggles: { a11y: true, perf: false, visual: false },
      visual: { threshold: 0.01 }
    });
    mockOpenPage.mockResolvedValue({
      browser: { close },
      page: {},
      runtimeSignals: { snapshot: vi.fn().mockReturnValue(createRuntimeSignals()) },
      resolvedUrl: "https://example.com/",
      resolvedHostResolverRules: "MAP example.com 203.0.113.10"
    });
    mockRunAxeScan.mockRejectedValue(new Error("axe failed"));
    mockCaptureScreenshots.mockResolvedValue([]);

    const { runAudit } = await import("../src/index.js");
    await expect(
      runAudit("https://example.com", {
        config: "configs/default.json",
        out: "artifacts",
        baselineDir: "baselines",
        setBaseline: false,
        failOnA11y: true,
        failOnPerf: true,
        failOnVisual: true,
        verbose: false,
        auth: null
      })
    ).rejects.toThrow("axe failed");

    expect(close).toHaveBeenCalledTimes(1);
  });

  it("forwards auth options to Playwright and Lighthouse runners", async () => {
    const close = vi.fn();
    mockLoadConfig.mockResolvedValue({
      toggles: { a11y: false, perf: true, visual: false },
      visual: { threshold: 0.01 }
    });
    mockOpenPage.mockResolvedValue({
      browser: { close },
      page: {},
      runtimeSignals: { snapshot: vi.fn().mockReturnValue(createRuntimeSignals()) },
      resolvedUrl: "https://example.com/",
      resolvedHostResolverRules: "MAP example.com 203.0.113.10"
    });
    mockCaptureScreenshots.mockResolvedValue([]);
    mockRunLighthouseAudit.mockResolvedValue({
      metrics: { performanceScore: 0.95, lcpMs: 1000, cls: 0.01, tbtMs: 50 },
      budgets: { performance: 0.9, lcpMs: 2500, cls: 0.1, tbtMs: 200 },
      budgetResults: { performance: true, lcp: true, cls: true, tbt: true },
      reportPath: path.resolve(process.cwd(), "artifacts", "lighthouse.json")
    });

    const auth = {
      headers: { "X-WQG-Auth": "Token token-123" },
      cookies: [{ name: "wqg_session", value: "abc123" }]
    };

    const { runAudit } = await import("../src/index.js");
    await runAudit("https://example.com", {
      config: "configs/default.json",
      out: "artifacts",
      baselineDir: "baselines",
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false,
      auth
    });

    expect(mockOpenPage).toHaveBeenCalledWith(
      "https://example.com/",
      expect.any(Object),
      expect.any(Object),
      auth,
      expect.objectContaining({
        hostResolverRules: expect.any(String),
        targetPolicy: expect.objectContaining({
          allowInternalTargets: false,
          blockInternalTargets: true
        })
      })
    );
    expect(mockRunLighthouseAudit).toHaveBeenCalledWith(
      "https://example.com/",
      expect.any(String),
      expect.any(Object),
      expect.any(Object),
      auth,
      expect.objectContaining({
        hostResolverRules: "MAP example.com 203.0.113.10",
        targetPolicy: expect.objectContaining({
          allowInternalTargets: false,
          blockInternalTargets: true
        })
      })
    );
    expect(mockBuildSummary.mock.calls[0]?.[0]?.url).toBe("https://example.com/");
    expect(mockBuildSummaryV2.mock.calls[0]?.[0]?.url).toBe("https://example.com/");
  });

  it("marks a multi-target bundle sensitive after a redirect URL is observed", async () => {
    const complete = vi.fn(async (afterPromotion?: () => Promise<void>) => afterPromotion?.());
    mockPrepareOutputBundle.mockImplementation(async (outDir: string) => ({
      stagingDir: outDir,
      runId: "test-run",
      complete,
      abort: vi.fn().mockResolvedValue(undefined)
    }));
    mockLoadConfig.mockResolvedValue({
      toggles: { a11y: false, perf: false, visual: false },
      visual: { threshold: 0.01 },
      screenshots: [],
      trends: {
        enabled: true,
        historyDir: ".wqg-history",
        maxSnapshots: 5,
        dashboard: { window: 5 }
      },
      urls: [
        { name: "home", url: "https://example.com/" },
        { name: "docs", url: "https://docs.example.com/" }
      ]
    });
    const opened = {
      browser: { close: vi.fn().mockResolvedValue(undefined) },
      page: {},
      runtimeSignals: { snapshot: () => createRuntimeSignals() },
      resolvedUrl: "https://example.com/",
      resolvedHostResolverRules: "MAP example.com 203.0.113.10"
    };
    mockCaptureScreenshots.mockResolvedValue([]);
    let lifecycleCalls = 0;
    let observeRedirect = true;
    mockRunPlaywrightLifecycle.mockImplementation(
      async (_url, _config, _logger, _auth, browserOptions, run) => {
        lifecycleCalls += 1;
        if (observeRedirect && lifecycleCalls === 1) {
          browserOptions.targetPolicy.observeUrl(
            "https://login.example.com/callback?code=demo-value"
          );
        }
        return run(opened);
      }
    );

    const orchestration = await import("../src/audit/orchestration.js");
    const writeTrendSnapshot = vi
      .spyOn(orchestration, "writeTrendSnapshot")
      .mockResolvedValue(undefined);
    const { runAudit } = await import("../src/index.js");
    await runAudit(undefined, {
      config: "configs/default.json",
      out: "artifacts",
      baselineDir: "baselines",
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false
    });

    expect(lifecycleCalls).toBe(2);
    expect(complete).toHaveBeenCalledWith(expect.any(Function), true);
    expect(writeTrendSnapshot).not.toHaveBeenCalled();

    lifecycleCalls = 0;
    observeRedirect = false;
    const plainResult = await runAudit(undefined, {
      config: "configs/default.json",
      out: "artifacts",
      baselineDir: "baselines",
      setBaseline: false,
      failOnA11y: true,
      failOnPerf: true,
      failOnVisual: true,
      verbose: false
    });

    expect(plainResult.summaryV2.trend.status).toBe("no_previous");
    expect(writeTrendSnapshot).toHaveBeenCalledTimes(1);
  });

  it("keeps the previous bundle untouched if an enabled engine cannot load", async () => {
    mockLoadConfig.mockResolvedValue(createFullConfig());
    mockLoadLighthouse.mockRejectedValueOnce(new Error("Lighthouse could not load"));

    const { runAudit } = await import("../src/index.js");
    await expect(
      runAudit("https://example.com", {
        out: "artifacts",
        baselineDir: "baselines",
        setBaseline: false,
        failOnA11y: true,
        failOnPerf: true,
        failOnVisual: true,
        verbose: false
      })
    ).rejects.toThrow("Lighthouse could not load");

    expect(mockPrepareOutputBundle).not.toHaveBeenCalled();
    expect(mockOpenPage).not.toHaveBeenCalled();
  });

  it("fails fast on invalid config loading without opening browser", async () => {
    mockLoadConfig.mockRejectedValue(new Error("Invalid config"));

    const { runAudit } = await import("../src/index.js");
    await expect(
      runAudit("https://example.com", {
        config: "configs/default.json",
        out: "artifacts",
        baselineDir: "baselines",
        setBaseline: false,
        failOnA11y: true,
        failOnPerf: true,
        failOnVisual: true,
        verbose: false,
        auth: null
      })
    ).rejects.toThrow("Invalid config");

    expect(mockLoadPlaywright).not.toHaveBeenCalled();
    expect(mockLoadLighthouse).not.toHaveBeenCalled();
    expect(mockOpenPage).not.toHaveBeenCalled();
  });
});
