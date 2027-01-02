import type { AuditSummaryV2 } from "../audit/orchestration.js";
import { isUnverifiedComparison, type InsightSeverity, type InsightSource } from "./summary.js";

export const PR_RISK_LEDGER_ARTIFACT_NAMES = {
  json: "pr-risk-ledger.json",
  markdown: "pr-risk-ledger.md"
} as const;

export const PR_RISK_LEDGER_SCHEMA_URI =
  "https://raw.githubusercontent.com/Jahrome907/web-quality-gatekeeper/v3/schemas/pr-risk-ledger.v1.json";
export const PR_RISK_LEDGER_SCHEMA_VERSION = "1.0.0";

export type PrRiskLedgerSeverity = "critical" | "high" | "medium" | "low";
export type PrRiskLedgerSource = "a11y" | "perf" | "visual" | "runtime" | "trend" | "aggregate";

export interface PrRiskLedgerEntry {
  id: string;
  severity: PrRiskLedgerSeverity;
  source: PrRiskLedgerSource;
  title: string;
  affectedSurfaces: string[];
  evidence: string[];
  recommendedAction: string;
  verification: string;
}

export interface PrRiskLedger {
  $schema: string;
  schemaVersion: string;
  generatedAt: string;
  toolVersion: string;
  overallStatus: AuditSummaryV2["overallStatus"];
  mode: AuditSummaryV2["mode"];
  primaryUrl: string;
  summaryPath: string;
  reportPath: string;
  riskCount: number;
  highestSeverity: PrRiskLedgerSeverity | "none";
  entries: PrRiskLedgerEntry[];
}

const SEVERITY_RANK: Record<PrRiskLedgerSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

function toAffectedSurfaces(
  summary: AuditSummaryV2,
  predicate: (page: AuditSummaryV2["pages"][number]) => boolean
): string[] {
  const surfaces = summary.pages.filter(predicate).map((page) => `${page.name} (${page.url})`);
  return surfaces.length > 0 ? surfaces : [summary.primaryUrl];
}

function toPageSurface(page: AuditSummaryV2["pages"][number]): string {
  return `${page.name} (${page.url})`;
}

function affectedSurfacesForInsight(summary: AuditSummaryV2, insightId: string): string[] {
  const surfaces = summary.pages
    .filter((page) =>
      page.details.insights?.recommendations.some((insight) => insight.id === insightId)
    )
    .map(toPageSurface);

  return surfaces.length > 0 ? surfaces : [summary.primaryUrl];
}

function affectedSurfacesForTrend(summary: AuditSummaryV2, insightId: string): string[] {
  const canonicalId = insightId.replace(/^trend:/, "");
  const pages = summary.trend.pages.filter((page) => {
    switch (canonicalId) {
      case "a11y-regression":
        return (page.a11yViolations.delta ?? 0) > 0;
      case "perf-regression":
        return (page.performanceScore.delta ?? 0) < 0;
      case "visual-regression":
        return (page.maxMismatchRatio.delta ?? 0) > 0;
      case "flaky-gate":
        return page.statusChanged;
      default:
        return false;
    }
  });

  const surfaces = pages.map((page) => `${page.name} (${page.url})`);
  return surfaces.length > 0 ? surfaces : [summary.primaryUrl];
}

function sumPageMetric(
  summary: AuditSummaryV2,
  selector: (page: AuditSummaryV2["pages"][number]) => number
): number {
  return summary.pages.reduce((total, page) => total + selector(page), 0);
}

function normalizeSeverity(severity: InsightSeverity): PrRiskLedgerSeverity {
  return severity;
}

function normalizeSource(source: InsightSource): PrRiskLedgerSource {
  return source;
}

function sortEntries(entries: PrRiskLedgerEntry[]): PrRiskLedgerEntry[] {
  return [...entries].sort((left, right) => {
    const severityDelta = SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity];
    return severityDelta === 0 ? left.id.localeCompare(right.id) : severityDelta;
  });
}

function highestSeverity(entries: PrRiskLedgerEntry[]): PrRiskLedger["highestSeverity"] {
  return entries.reduce<PrRiskLedger["highestSeverity"]>((highest, entry) => {
    if (highest === "none") {
      return entry.severity;
    }
    return SEVERITY_RANK[entry.severity] > SEVERITY_RANK[highest] ? entry.severity : highest;
  }, "none");
}

function escapeMarkdownText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, " ")
    .replace(/([[\]()`*_{}#!+|])/g, "\\$1");
}

function codeSpan(value: string): string {
  const normalized = value.replace(/\r?\n/g, " ");
  const longestRun = Math.max(0, ...(normalized.match(/`+/g) ?? []).map((run) => run.length));
  const delimiter = "`".repeat(longestRun + 1);
  const escaped = normalized.replace(/\\/g, "\\\\");
  const needsPadding =
    escaped.startsWith("`") ||
    escaped.endsWith("`") ||
    escaped.startsWith(" ") ||
    escaped.endsWith(" ");
  return needsPadding
    ? `${delimiter} ${escaped} ${delimiter}`
    : `${delimiter}${escaped}${delimiter}`;
}

export function buildPrRiskLedger(summary: AuditSummaryV2): PrRiskLedger {
  const entries: PrRiskLedgerEntry[] = [];

  if (summary.rollup.failedPages > 0) {
    entries.push({
      id: "aggregate:failed-pages",
      severity: "high",
      source: "aggregate",
      title: `${summary.rollup.failedPages} audited page${summary.rollup.failedPages === 1 ? "" : "s"} failed the gate`,
      affectedSurfaces: toAffectedSurfaces(summary, (page) => page.overallStatus === "fail"),
      evidence: [
        `Overall status: ${summary.overallStatus}`,
        `Failed pages: ${summary.rollup.failedPages}/${summary.rollup.pageCount}`
      ],
      recommendedAction: "Review the failing page artifacts before merging.",
      verification: `Open ${summary.artifacts.report} and confirm each failed page has a matching remediation plan.`
    });
  }

  if (summary.rollup.a11yViolations > 0) {
    entries.push({
      id: "a11y:violations",
      severity: "high",
      source: "a11y",
      title: "Accessibility violations require triage",
      affectedSurfaces: toAffectedSurfaces(summary, (page) => page.metrics.a11yViolations > 0),
      evidence: [`A11y violations: ${summary.rollup.a11yViolations}`],
      recommendedAction:
        "Fix critical and serious accessibility issues first, then rerun the gate.",
      verification: "Confirm the next summary reports zero blocking accessibility violations."
    });
  }

  if (summary.rollup.performanceBudgetFailures > 0) {
    entries.push({
      id: "perf:budget-failures",
      severity: "medium",
      source: "perf",
      title: "Performance budgets failed",
      affectedSurfaces: toAffectedSurfaces(summary, (page) => page.steps.perf === "fail"),
      evidence: [`Performance budget failures: ${summary.rollup.performanceBudgetFailures}`],
      recommendedAction:
        "Inspect Lighthouse opportunities and adjust the page before relaxing budgets.",
      verification: "Rerun the audit and confirm all performance budget checks pass."
    });
  }

  if (summary.rollup.visualFailures > 0) {
    const incomplete: string[] = [];
    const changed: string[] = [];
    for (const page of summary.pages) {
      const visual = page.details.visual;
      if (!visual?.failed) continue;
      // Different screenshots on the same page can require both actions.
      if (visual.results.some(isUnverifiedComparison)) incomplete.push(toPageSurface(page));
      if (visual.maxMismatchRatio > visual.threshold) changed.push(toPageSurface(page));
    }
    if (incomplete.length > 0) {
      entries.push({
        id: "visual:integrity",
        severity: "high",
        source: "visual",
        title: "Visual comparisons incomplete",
        affectedSurfaces: incomplete,
        evidence: [`Pages with skipped visual comparisons: ${incomplete.length}`],
        recommendedAction:
          "Restore baseline integrity using the reviewed PNGs and their matching manifest.",
        verification: "Rerun all comparisons and review any remaining visual differences."
      });
    }
    if (changed.length > 0) {
      entries.push({
        id: "visual:diff-failures",
        severity: "medium",
        source: "visual",
        title: "Visual regression threshold exceeded",
        affectedSurfaces: changed,
        evidence: [`Visual failures: ${changed.length}`],
        recommendedAction:
          "Review diff artifacts and update baselines only for intentional UI changes.",
        verification:
          "Confirm the diff artifact matches an approved visual change or rerun after fixing the UI."
      });
    }
  }

  const consoleErrors = sumPageMetric(summary, (page) => page.metrics.consoleErrors);
  const jsErrors = sumPageMetric(summary, (page) => page.metrics.jsErrors);
  const failedRequests = sumPageMetric(summary, (page) => page.metrics.failedRequests);
  if (consoleErrors > 0 || jsErrors > 0 || failedRequests > 0) {
    entries.push({
      id: "runtime:signals",
      severity: jsErrors > 0 || failedRequests > 0 ? "high" : "medium",
      source: "runtime",
      title: "Runtime signals need review",
      affectedSurfaces: toAffectedSurfaces(
        summary,
        (page) =>
          page.metrics.consoleErrors > 0 ||
          page.metrics.jsErrors > 0 ||
          page.metrics.failedRequests > 0
      ),
      evidence: [
        `Console errors: ${consoleErrors}`,
        `JavaScript errors: ${jsErrors}`,
        `Failed requests: ${failedRequests}`
      ],
      recommendedAction:
        "Resolve runtime errors and failed requests before treating the gate as healthy.",
      verification:
        "Rerun the audit and confirm runtime error and failed request counts return to zero."
    });
  }

  for (const insight of summary.insights?.recommendations ?? []) {
    entries.push({
      id: `insight:${insight.id}`,
      severity: normalizeSeverity(insight.severity),
      source: normalizeSource(insight.source),
      title: insight.title,
      affectedSurfaces: affectedSurfacesForInsight(summary, insight.id),
      evidence: insight.evidence,
      recommendedAction: insight.remediation.join(" "),
      verification: insight.verification.join(" ")
    });
  }

  for (const insight of summary.trend.insights) {
    entries.push({
      id: `trend:${insight.id}`,
      severity: insight.severity,
      source: "trend",
      title: insight.title,
      affectedSurfaces: affectedSurfacesForTrend(summary, insight.id),
      evidence: [summary.trend.message ?? `Trend status: ${summary.trend.status}`],
      recommendedAction: insight.recommendation,
      verification: "Rerun with trend history enabled and confirm the trend insight clears."
    });
  }

  const sortedEntries = sortEntries(entries);
  return {
    $schema: PR_RISK_LEDGER_SCHEMA_URI,
    schemaVersion: PR_RISK_LEDGER_SCHEMA_VERSION,
    generatedAt: summary.startedAt,
    toolVersion: summary.toolVersion,
    overallStatus: summary.overallStatus,
    mode: summary.mode,
    primaryUrl: summary.primaryUrl,
    summaryPath: summary.artifacts.summaryV2,
    reportPath: summary.artifacts.report,
    riskCount: sortedEntries.length,
    highestSeverity: highestSeverity(sortedEntries),
    entries: sortedEntries
  };
}

export function formatPrRiskLedgerAsMarkdown(ledger: PrRiskLedger): string {
  const lines = [
    "# PR Risk Ledger",
    "",
    `- Overall status: **${ledger.overallStatus.toUpperCase()}**`,
    `- Highest severity: **${ledger.highestSeverity}**`,
    `- Risks: ${ledger.riskCount}`,
    `- Report: ${codeSpan(ledger.reportPath)}`,
    `- Summary: ${codeSpan(ledger.summaryPath)}`,
    ""
  ];

  if (ledger.entries.length === 0) {
    lines.push("No merge-risk entries are present for this run.", "");
    return lines.join("\n");
  }

  for (const entry of ledger.entries) {
    lines.push(`## ${entry.severity.toUpperCase()} - ${escapeMarkdownText(entry.title)}`);
    lines.push("");
    lines.push(`- Source: ${escapeMarkdownText(entry.source)}`);
    lines.push(`- Affected surfaces: ${entry.affectedSurfaces.map(escapeMarkdownText).join("; ")}`);
    lines.push(`- Recommended action: ${escapeMarkdownText(entry.recommendedAction)}`);
    lines.push(`- Verification: ${escapeMarkdownText(entry.verification)}`);
    lines.push("- Evidence:");
    for (const evidence of entry.evidence) {
      lines.push(`  - ${escapeMarkdownText(evidence)}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
