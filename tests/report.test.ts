import { describe, expect, it } from "vitest";
import { buildHtmlReport } from "../src/report/html.js";
import type { Summary, SummaryV2 } from "../src/report/summary.js";
import type { AggregateHtmlReport } from "../src/report/viewModel.js";

const summary: Summary = {
  $schema:
    "https://raw.githubusercontent.com/Jahrome907/web-quality-gatekeeper/v1/schemas/summary.v1.json",
  schemaVersion: "1.1.0",
  toolVersion: "3.0.0",
  overallStatus: "pass",
  url: "https://example.com",
  startedAt: "2024-01-01T00:00:00.000Z",
  durationMs: 1234,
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
  screenshots: [
    {
      name: "home",
      path: "screenshots/home.png",
      url: "https://example.com",
      fullPage: true
    }
  ],
  a11y: {
    violations: 0,
    countsByImpact: {
      critical: 0,
      serious: 0,
      moderate: 0,
      minor: 0
    },
    reportPath: "axe.json",
    details: [],
    metadata: {
      totalViolations: 0,
      keptViolations: 0,
      droppedViolations: 0,
      droppedNodes: 0
    }
  },
  performance: {
    metrics: {
      performanceScore: 0.92,
      lcpMs: 1800,
      cls: 0.04,
      tbtMs: 120
    },
    budgets: {
      performance: 0.9,
      lcpMs: 2500,
      cls: 0.1,
      tbtMs: 200
    },
    budgetResults: {
      performance: true,
      lcp: true,
      cls: true,
      tbt: true
    },
    reportPath: "lighthouse.json",
    categoryScores: {
      performance: 0.92,
      accessibility: 0.94,
      bestPractices: 0.88,
      seo: 0.91
    },
    extendedMetrics: {
      fcpMs: 1200,
      speedIndexMs: 2100,
      ttiMs: 2400,
      ttfbMs: 420
    },
    opportunities: [
      {
        id: "render-blocking-resources",
        title: "Eliminate render-blocking resources",
        score: 0.42,
        displayValue: "Potential savings of 400 ms",
        estimatedSavingsMs: 400,
        estimatedSavingsBytes: 24576
      },
      {
        id: "unused-css-rules",
        title: "Reduce unused CSS",
        score: 0.51,
        displayValue: "Potential savings of 14 KiB",
        estimatedSavingsMs: 120,
        estimatedSavingsBytes: 14336
      }
    ]
  },
  visual: {
    results: [
      {
        name: "home",
        currentPath: "screenshots/home.png",
        baselinePath: "../baselines/home.png",
        diffPath: "diffs/home.png",
        mismatchRatio: 0.0,
        status: "diffed"
      }
    ],
    threshold: 0.01,
    failed: false,
    maxMismatchRatio: 0
  }
};

it("preserves the machine report's opportunity order without mixing bytes and time", () => {
  const report = structuredClone(summary);
  report.performance!.opportunities = [
    {
      id: "time-first",
      title: "Time first",
      score: 0.5,
      displayValue: "",
      estimatedSavingsMs: 200,
      estimatedSavingsBytes: 0
    },
    {
      id: "bytes-second",
      title: "Bytes second",
      score: 0.5,
      displayValue: "",
      estimatedSavingsMs: 100,
      estimatedSavingsBytes: 1000000
    }
  ];
  const html = buildHtmlReport(report);
  expect(html.indexOf('class="opportunity-id">time-first')).toBeGreaterThan(-1);
  expect(html.indexOf('class="opportunity-id">time-first')).toBeLessThan(
    html.indexOf('class="opportunity-id">bytes-second')
  );
});

function createSummaryV2(overrides?: Partial<SummaryV2>): SummaryV2 {
  return {
    ...summary,
    $schema:
      "https://raw.githubusercontent.com/Jahrome907/web-quality-gatekeeper/v2/schemas/summary.v2.json",
    schemaVersion: "2.3.0",
    artifacts: {
      ...summary.artifacts,
      summaryV2: "summary.v2.json"
    },
    runtimeSignals: {
      console: {
        total: 0,
        errorCount: 0,
        warningCount: 0,
        dropped: 0,
        messages: []
      },
      jsErrors: {
        total: 0,
        dropped: 0,
        errors: []
      },
      network: {
        totalRequests: 4,
        failedRequests: 0,
        transferSizeBytes: 2048,
        resourceTypeBreakdown: {
          document: 1,
          script: 2,
          stylesheet: 1
        }
      }
    },
    insights: null,
    ...overrides
  };
}

describe("buildHtmlReport", () => {
  it("opens with a single verdict and omits an empty findings section", () => {
    const html = buildHtmlReport(summary);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('<h1 class="target">https://example.com</h1>');
    expect(html).toContain('<span class="verdict pass">Audit passed</span>');
    expect(html).toContain('<table class="checks" aria-label="Check results">');
    expect(html).toContain('data-view-mode="simple"');
    expect(html).toContain('data-view-mode="detailed"');
    expect(html).not.toContain('id="action-plan"');
    expect(html).not.toContain('href="#action-plan"');
  });

  it("shows non-blocking findings on an audit that passed", () => {
    const html = buildHtmlReport({
      ...summary,
      a11y: { ...summary.a11y!, violations: 1 },
      performance: {
        ...summary.performance!,
        budgetResults: { ...summary.performance!.budgetResults, lcp: false }
      },
      visual: { ...summary.visual!, failed: true }
    });
    expect(html).toContain('<span class="verdict pass">Audit passed</span>');
    for (const label of ["Accessibility", "Performance", "Visual comparison"]) {
      expect(html).toContain(`>${label}</a></th><td><span class="pill warning">Warning</span>`);
    }
  });

  it("keeps Simple view jump links aligned with visible report sections", () => {
    const html = buildHtmlReport(summary);
    const simpleTargets = [
      "overview",
      "category-scores",
      "core-web-vitals",
      "playwright-captures",
      "accessibility-summary"
    ];
    const detailedTargets = [
      "accessibility-violations",
      "lighthouse-opportunities",
      "visual-comparisons",
      "runtime-errors",
      "resource-breakdown"
    ];

    expect(html).toContain('[data-report-view="simple"] [data-view-nav="detailed"]');

    for (const target of simpleTargets) {
      expect(html).toContain(
        `<li data-view-nav="simple"><a class="jump-nav-link" href="#${target}">`
      );
      expect(html).toMatch(new RegExp(`<[^>]+id="${target}"[^>]+data-view-section="simple"`));
    }

    for (const target of detailedTargets) {
      expect(html).toContain(
        `<li data-view-nav="detailed"><a class="jump-nav-link" href="#${target}">`
      );
      expect(html).toMatch(new RegExp(`<[^>]+id="${target}"[^>]+data-view-section="detailed"`));
    }
  });

  it("shows 8 items by default with expandable view-all for large screenshot galleries", () => {
    const html = buildHtmlReport({
      ...summary,
      screenshots: Array.from({ length: 10 }, (_, index) => ({
        name: `shot-${index + 1}`,
        path: `screenshots/shot-${index + 1}.png`,
        url: "https://example.com",
        fullPage: true
      })),
      visual: {
        ...summary.visual!,
        results: Array.from({ length: 10 }, (_, index) => ({
          name: `view-${index + 1}`,
          currentPath: `screenshots/view-${index + 1}.png`,
          baselinePath: `../baselines/view-${index + 1}.png`,
          diffPath: `diffs/view-${index + 1}.png`,
          mismatchRatio: 0,
          status: "diffed" as const
        }))
      }
    });

    expect(html).toContain("View all 10 screenshots");
    expect(html).toContain("View all 10 visual comparisons");
    expect((html.match(/class="gallery-expander"/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("renders click-to-enlarge image controls and lightbox shell", () => {
    const html = buildHtmlReport(summary);
    expect(html).toContain('class="zoom-trigger"');
    expect(html).toContain('id="image-lightbox"');
    expect(html).toContain('id="lightbox-image"');
    expect(html).toContain('data-preview-src="screenshots/home.png"');
    expect(html).toContain('data-preview-src="../baselines/home.png"');
    expect(html).toContain('["http:", "https:", "file:"].includes(previewUrl.protocol)');
    expect(html).not.toContain('lightboxImage.setAttribute("src", src)');
    expect(html).toContain('aria-label="Image preview"');
  });

  it.each(["report.html", "pages/01-home/report.html"])(
    "preserves literal baseline folder names in the slider and zoom links of %s",
    (reportPath) => {
      const report = structuredClone(summary);
      const baseline = "../Proof #1/50% %23 café/home.png";
      report.visual!.results[0]!.baselinePath = baseline;
      const html = buildHtmlReport(report, { reportPath });
      const root = new URL("file:///checkout/artifacts/");
      const links = [...html.matchAll(/(?:src|data-preview-src)="([^"]*Proof[^"]*)"/g)];
      expect(links).toHaveLength(3);
      for (const [, src] of links) {
        const image = new URL(src!, new URL(reportPath, root));
        expect(image.hash).toBe("");
        expect(decodeURIComponent(image.pathname)).toBe("/checkout/Proof #1/50% %23 café/home.png");
      }
      expect(report.visual!.results[0]!.baselinePath).toBe(baseline);
    }
  );

  it("rebases local bundle assets for a per-page report without changing external URLs or fragments", () => {
    const html = buildHtmlReport(
      {
        ...summary,
        screenshots: [
          {
            ...summary.screenshots[0]!,
            path: "pages/01-landing/screenshots/home.png"
          }
        ],
        visual: {
          ...summary.visual!,
          results: [
            {
              ...summary.visual!.results[0]!,
              baselinePath: "baselines/home.png",
              currentPath: "pages/01-landing/screenshots/home.png",
              diffPath: "pages/01-landing/diffs/home.png"
            }
          ]
        }
      },
      { reportPath: "pages/01-landing/report.html" }
    );

    expect(html).toContain('src="screenshots/home.png"');
    expect(html).toContain('src="../../baselines/home.png"');
    expect(html).toContain('src="diffs/home.png"');

    const externalHtml = buildHtmlReport(
      {
        ...summary,
        screenshots: [
          {
            ...summary.screenshots[0]!,
            path: "https://cdn.example.com/home.png"
          }
        ]
      },
      { reportPath: "pages/01-landing/report.html" }
    );
    expect(externalHtml).toContain('src="https://cdn.example.com/home.png"');
  });

  it("renders diagnostics and resource breakdown from canonical runtimeSignals", () => {
    const enrichedSummary = {
      ...summary,
      runtimeSignals: {
        console: {
          total: 9,
          errorCount: 7,
          warningCount: 1,
          dropped: 2,
          messages: [
            {
              type: "error",
              text: "Failed to load analytics script",
              location: "https://example.com/app.js:12:8"
            }
          ]
        },
        jsErrors: {
          total: 2,
          dropped: 0,
          errors: [
            {
              message: "TypeError: cannot read property",
              stack: "TypeError at app.js:88:5"
            }
          ]
        },
        network: {
          totalRequests: 21,
          failedRequests: 1,
          transferSizeBytes: 300000,
          resourceTypeBreakdown: {
            script: 9,
            stylesheet: 4,
            image: 6,
            font: 2
          }
        }
      }
    } as Summary;

    const html = buildHtmlReport(enrichedSummary);
    expect(html).toContain("Failed to load analytics script");
    expect(html).toContain("Showing 1 of 7 entries.");
    expect(html).toContain("Total transfer size");
    expect(html).toContain("JS");
    expect(html).toContain("Image");
    expect(html).toContain('class="resource-stack" aria-hidden="true"');
    expect(html).toContain("resource-legend-item");
  });

  it("keeps compatibility fallback for legacy performance diagnostics", () => {
    const fallbackSummary = {
      ...summary,
      performance: {
        ...summary.performance!,
        diagnostics: {
          consoleErrors: {
            total: 1,
            entries: [
              {
                message: "Legacy console error",
                source: "console.error",
                url: "https://example.com/legacy.js",
                line: 4,
                column: 2
              }
            ]
          },
          jsErrors: {
            total: 1,
            entries: [{ message: "Legacy TypeError" }]
          },
          resourceBreakdown: {
            totalBytes: 3000,
            totalRequests: 3,
            items: [
              { type: "script", transferSize: 1500, requestCount: 1 },
              { type: "image", transferSize: 1000, requestCount: 1 },
              { type: "font", transferSize: 500, requestCount: 1 }
            ]
          }
        }
      }
    } as Summary;

    const html = buildHtmlReport(fallbackSummary);
    expect(html).toContain("Legacy console error");
    expect(html).toContain("Legacy TypeError");
    expect(html).toContain("Total transfer size: 2.9 KB");
  });

  it("defensively renders runtime signals, resources, and visual asset paths", () => {
    const defensiveSummary = {
      ...summary,
      visual: {
        ...summary.visual!,
        results: summary.visual!.results.map((result) => ({
          ...result,
          baselinePath: "",
          currentPath: "   ",
          diffPath: null
        }))
      },
      performance: {
        ...summary.performance!,
        diagnostics: {
          consoleErrors: {
            count: -7,
            entries: [{ ignored: true }]
          },
          jsErrors: {
            count: 2,
            entries: [{ message: "ReferenceError: missingVar is not defined" }]
          },
          resourceBreakdown: {
            totalBytes: -10,
            totalRequests: -3,
            items: [{ resourceType: "script", transferSize: -5000, requestCount: -1 }]
          }
        }
      }
    } as Summary;

    const html = buildHtmlReport(defensiveSummary);
    expect(html).toContain("Baseline unavailable");
    expect(html).toContain("Current unavailable");
    expect(html).toContain("Diff unavailable");
    expect(html).toContain("No console error details available.");
    expect(html).toContain("Total transfer size: 0 B");
    expect(html).toContain("Total requests: 0");
  });

  it("renders screenshot gallery fallback when no Playwright screenshots were captured", () => {
    const html = buildHtmlReport({
      ...summary,
      screenshots: []
    });

    expect(html).toContain("<h2>Screenshots</h2>");
    expect(html).toContain("No Playwright screenshots were captured.");
  });

  it("keeps each image paired with its comparison label", () => {
    const html = buildHtmlReport(summary);
    const section = html.match(/<h2>Visual comparisons<\/h2>[\s\S]*?<\/section>/)?.[0];
    for (const label of ["Baseline", "Current", "Diff"]) {
      expect(section).toContain(`<figcaption>${label}</figcaption>`);
    }
  });

  it("renders aggregate coverage honestly and includes trend insights for root reports", () => {
    const landing = createSummaryV2({
      url: "https://example.com/",
      screenshots: [
        {
          name: "landing",
          path: "pages/01-landing/screenshots/home.png",
          url: "https://example.com/",
          fullPage: true
        }
      ]
    });
    const pricing = createSummaryV2({
      url: "https://example.com/pricing",
      screenshots: [
        {
          name: "pricing",
          path: "pages/02-pricing/screenshots/home.png",
          url: "https://example.com/pricing",
          fullPage: true
        }
      ]
    });
    const aggregateReport: AggregateHtmlReport = {
      kind: "aggregate",
      steps: {
        playwright: "pass",
        a11y: "pass",
        perf: "pass",
        visual: "pass"
      },
      summary: {
        $schema:
          "https://raw.githubusercontent.com/Jahrome907/web-quality-gatekeeper/v2/schemas/summary.v2.json",
        schemaVersion: "2.3.0",
        toolVersion: "3.1.4",
        mode: "multi",
        overallStatus: "pass",
        startedAt: "2026-04-29T00:00:00.000Z",
        durationMs: 3456,
        primaryUrl: "https://example.com/",
        schemaPointers: {
          v1: "https://example.com/summary.v1.json",
          v2: "https://example.com/summary.v2.json"
        },
        schemaVersions: {
          v1: "1.1.0",
          v2: "2.3.0"
        },
        compatibility: {
          v1SummaryPath: "summary.json",
          v1Schema: "https://example.com/summary.v1.json",
          v1SchemaVersion: "1.1.0",
          note: "compat"
        },
        artifacts: {
          summary: "summary.json",
          summaryV2: "summary.v2.json",
          report: "report.html",
          prRiskLedgerJson: "pr-risk-ledger.json",
          prRiskLedgerMd: "pr-risk-ledger.md",
          trendDashboardHtml: null,
          trendHistoryJson: null,
          actionPlanMd: "action-plan.md"
        },
        rollup: {
          pageCount: 2,
          failedPages: 0,
          a11yViolations: 0,
          performanceBudgetFailures: 0,
          visualFailures: 0
        },
        pages: [
          {
            index: 0,
            name: "landing",
            url: "https://example.com/",
            overallStatus: "pass",
            startedAt: landing.startedAt,
            durationMs: landing.durationMs,
            steps: landing.steps,
            artifacts: {
              summary: "pages/01-landing/summary.json",
              summaryV2: "pages/01-landing/summary.v2.json",
              report: "pages/01-landing/report.html"
            },
            metrics: {
              a11yViolations: 0,
              performanceScore: 0.92,
              maxMismatchRatio: 0,
              consoleErrors: 0,
              jsErrors: 0,
              failedRequests: 0
            },
            details: landing
          },
          {
            index: 1,
            name: "pricing",
            url: "https://example.com/pricing",
            overallStatus: "pass",
            startedAt: pricing.startedAt,
            durationMs: pricing.durationMs,
            steps: pricing.steps,
            artifacts: {
              summary: "pages/02-pricing/summary.json",
              summaryV2: "pages/02-pricing/summary.v2.json",
              report: "pages/02-pricing/report.html"
            },
            metrics: {
              a11yViolations: 0,
              performanceScore: 0.91,
              maxMismatchRatio: 0,
              consoleErrors: 0,
              jsErrors: 0,
              failedRequests: 0
            },
            details: pricing
          }
        ],
        trend: {
          status: "ready",
          historyDir: ".wqg-history",
          previousSnapshotPath: "prev.summary.v2.json",
          message: null,
          metrics: null,
          pages: [],
          history: null,
          insights: [
            {
              id: "trend:perf-regression",
              severity: "medium",
              title: "Performance budget failures increased",
              recommendation:
                "Address high-savings Lighthouse opportunities before tightening budgets."
            }
          ]
        },
        insights: {
          recommendations: [
            {
              id: "runtime:errors",
              source: "runtime",
              severity: "medium",
              title: "Fix runtime and console errors",
              why: "Runtime errors often cause broken UX and can mask quality regressions.",
              evidence: ["Console errors: 0"],
              remediation: ["Triage top repeated error signatures first."],
              verification: ["Re-run WQG and verify runtime error counts trend downward."],
              expectedImpact: "Improved runtime stability and fewer downstream test failures.",
              references: []
            }
          ]
        }
      }
    };

    const html = buildHtmlReport(aggregateReport);
    expect(html).toContain("Aggregate report for 2 pages");
    expect(html).toContain("of 2 pages checked");
    expect(html).toContain("<h2>Audited pages</h2>");
    expect(html).toContain(
      '<li data-view-nav="simple"><a class="jump-nav-link" href="#target-coverage">'
    );
    expect(html).toMatch(/<[^>]+id="target-coverage"[^>]+data-view-section="simple"/);
    expect(html).toContain('data-target-coverage-table="true"');
    expect(html).toContain('<a href="pages/01-landing/report.html">landing</a>');
    expect(html).toContain('<a href="pages/02-pricing/report.html">pricing</a>');
    expect(html).toContain("https://example.com/");
    expect(html).toContain("https://example.com/pricing");
    expect(html).toContain("Scores and diagnostics below are for");
    expect(html).toContain('href="#action-plan"');
    expect(html).toContain("<h3>Trends</h3>");
    expect(html).toContain("Performance budget failures increased");

    const singleTargetReport: AggregateHtmlReport = {
      ...aggregateReport,
      summary: {
        ...aggregateReport.summary,
        mode: "single",
        rollup: {
          ...aggregateReport.summary.rollup,
          pageCount: 1
        },
        pages: [aggregateReport.summary.pages[0]!]
      }
    };
    const singleTargetHtml = buildHtmlReport(singleTargetReport);

    expect(singleTargetHtml).toContain("https://example.com/");
    expect(singleTargetHtml).toContain("<h3>Trends</h3>");
    expect(singleTargetHtml).toContain("Performance budget failures increased");
    expect(singleTargetHtml).not.toContain("Aggregate report for 1 pages");
    expect(singleTargetHtml).not.toContain("<h2>Audited pages</h2>");
  });
});
