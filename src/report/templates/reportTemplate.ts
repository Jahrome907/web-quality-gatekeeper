import { gatekeeperLogoUrl } from "./brand.js";
import { comparisonScript } from "./imageComparison.js";
import { reportStyles } from "./reportStyles.js";
import { isUnverifiedComparison, type Summary, type SummaryV2 } from "../summary.js";
import type { ReportViewModel } from "../viewModel.js";

type VitalState = "pass" | "needs-improvement" | "fail" | "unknown";
type GaugeKey = "performance" | "accessibility" | "best-practices" | "seo";

interface DiagnosticEntry {
  message: string;
  source: string | null;
  location: string | null;
}

interface DiagnosticBucket {
  count: number;
  entries: DiagnosticEntry[];
  truncated: boolean;
  available: boolean;
}

interface DiagnosticsData {
  consoleErrors: DiagnosticBucket;
  jsErrors: DiagnosticBucket;
  available: boolean;
}

interface ResourceSlice {
  type: "JS" | "CSS" | "Image" | "Font" | "Other";
  bytes: number;
  requests: number;
}

interface ResourceBreakdownData {
  slices: ResourceSlice[];
  totalBytes: number;
  totalRequests: number;
  truncated: boolean;
  available: boolean;
}

interface VitalDefinition {
  id: string;
  label: string;
  unit: "ms" | "ratio";
  good: number;
  needsImprovement: number;
}

const MAX_DIAGNOSTIC_ROWS = 25;
const GALLERY_VISIBLE_COUNT = 8;
const VITAL_DEFINITIONS: VitalDefinition[] = [
  { id: "fcp", label: "First Contentful Paint", unit: "ms", good: 1800, needsImprovement: 3000 },
  { id: "lcp", label: "Largest Contentful Paint", unit: "ms", good: 2500, needsImprovement: 4000 },
  { id: "cls", label: "Cumulative Layout Shift", unit: "ratio", good: 0.1, needsImprovement: 0.25 },
  { id: "tbt", label: "Total Blocking Time", unit: "ms", good: 200, needsImprovement: 600 },
  { id: "ttfb", label: "Time to First Byte", unit: "ms", good: 800, needsImprovement: 1800 }
];

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatMs(value: number | null | undefined): string {
  if (typeof value !== "number") {
    return "n/a";
  }
  return `${Math.round(value)} ms`;
}

export function formatRatio(value: number | null | undefined): string {
  if (typeof value !== "number") {
    return "n/a";
  }
  return value.toFixed(4);
}

function toNonNegativeNumber(value: number): number {
  return value < 0 ? 0 : value;
}

function toNonNegativeInteger(value: number): number {
  return Math.max(0, Math.round(value));
}

function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  }).format(value);
}

function formatBytes(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }

  if (value < 1024) {
    return `${formatNumber(value, 0)} B`;
  }
  if (value < 1024 * 1024) {
    return `${formatNumber(value / 1024, 1)} KB`;
  }
  return `${formatNumber(value / (1024 * 1024), 2)} MB`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function toRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function firstFiniteNumber(...values: unknown[]): number | null {
  for (const value of values) {
    const numeric = toFiniteNumber(value);
    if (numeric !== null) {
      return numeric;
    }
  }
  return null;
}

function toBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function toStringValue(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function pickField(record: Record<string, unknown> | null, keys: string[]): unknown {
  if (!record) {
    return undefined;
  }
  for (const key of keys) {
    if (key in record && record[key] !== undefined && record[key] !== null) {
      return record[key];
    }
  }
  return undefined;
}

function statusPill(status: string): string {
  const normalized = status.toLowerCase();
  return `<span class="pill ${normalized}">${escapeHtml(formatStatusLabel(status))}</span>`;
}

function hasCheckFindings(summary: Summary | SummaryV2, check: keyof Summary["steps"]): boolean {
  if (check === "a11y") return (summary.a11y?.violations ?? 0) > 0;
  if (check === "perf")
    return Object.values(summary.performance?.budgetResults ?? {}).includes(false);
  return check === "visual" && summary.visual?.failed === true;
}

function formatStatusLabel(status: string): string {
  const normalized = status.replaceAll("-", " ").toLowerCase();
  return normalized.length > 0 ? `${normalized[0]!.toUpperCase()}${normalized.slice(1)}` : status;
}

function normalizeAssetPath(
  path: string | null | undefined,
  rebaseAssetPath: ((assetPath: string) => string) | undefined
): string | null {
  if (typeof path !== "string") {
    return null;
  }
  const trimmed = path.trim();
  return trimmed.length > 0 ? (rebaseAssetPath?.(trimmed) ?? trimmed) : null;
}

function renderZoomableImage(imagePath: string, alt: string): string {
  const escapedPath = escapeHtml(imagePath);
  const escapedAlt = escapeHtml(alt);
  return `
    <button
      type="button"
      class="zoom-trigger"
      data-preview-src="${escapedPath}"
      data-preview-alt="${escapedAlt}"
      aria-label="${escapeHtml(`Open ${alt} in larger view`)}"
    >
      <img src="${escapedPath}" alt="${escapedAlt}" loading="lazy" />
    </button>
  `;
}

function renderGalleryOverflow(items: string[], noun: string, containerClass: string): string {
  if (items.length <= GALLERY_VISIBLE_COUNT) {
    return "";
  }
  const remaining = items.slice(GALLERY_VISIBLE_COUNT).join("");
  return `
    <details class="gallery-expander">
      <summary>View all ${items.length} ${escapeHtml(noun)}</summary>
      <div class="${escapeHtml(containerClass)}">
        ${remaining}
      </div>
    </details>
  `;
}

function renderScore(label: string, score: number | null | undefined, key: GaugeKey): string {
  const value = typeof score === "number" ? Math.round(clamp(score, 0, 1) * 100) : null;
  return `<tr><th scope="row">
    <button type="button" class="score-button" data-gauge-key="${key}" aria-expanded="false" aria-controls="gauge-detail-${key}">
      <span class="score-label">${escapeHtml(label)}</span><span class="sr-only"> score breakdown</span>
    </button></th><td class="grade">${value ?? "n/a"}</td></tr>`;
}

function vitalState(value: number | null, def: VitalDefinition): VitalState {
  if (value === null) {
    return "unknown";
  }
  if (value <= def.good) {
    return "pass";
  }
  if (value <= def.needsImprovement) {
    return "needs-improvement";
  }
  return "fail";
}

function formatVitalValue(value: number | null, def: VitalDefinition): string {
  if (value === null) {
    return "n/a";
  }
  if (def.unit === "ratio") {
    return value.toFixed(3);
  }
  return `${Math.round(value)} ms`;
}

function renderVitalRow(def: VitalDefinition, value: number | null): string {
  const state = vitalState(value, def);
  const labels = {
    pass: "Good",
    "needs-improvement": "Needs improvement",
    fail: "Poor",
    unknown: "Unavailable"
  };
  return `<tr>
    <th scope="row"><span class="metric-name">${escapeHtml(def.label)}</span><abbr class="metric-abbr" title="${escapeHtml(def.label)}">${def.id.toUpperCase()}</abbr></th>
    <td>${escapeHtml(formatVitalValue(value, def))}</td>
    <td>≤ ${escapeHtml(formatVitalValue(def.good, def))}</td>
    <td class="${state}">${labels[state]}</td>
  </tr>`;
}

function normalizeDiagnosticEntry(value: unknown): DiagnosticEntry | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return {
      message: value.trim(),
      source: null,
      location: null
    };
  }

  const record = toRecord(value);
  if (!record) {
    return null;
  }

  const message = toStringValue(record.message) ?? toStringValue(record.text) ?? "";

  if (message.trim().length === 0) {
    return null;
  }

  const source = toStringValue(record.type) ?? toStringValue(record.source);
  const locationDirect = toStringValue(record.location);
  const url = toStringValue(record.url) ?? toStringValue(record.file);
  const line = toFiniteNumber(record.line) ?? toFiniteNumber(record.lineNumber);
  const column = toFiniteNumber(record.column) ?? toFiniteNumber(record.columnNumber);

  let location: string | null = locationDirect;
  if (!location && url) {
    location = url;
    if (line !== null) {
      location += `:${Math.round(line)}`;
      if (column !== null) {
        location += `:${Math.round(column)}`;
      }
    }
  }

  return {
    message: message.trim(),
    source,
    location
  };
}

function extractDiagnosticBucket(source: unknown): DiagnosticBucket {
  if (source === undefined || source === null) {
    return { count: 0, entries: [], truncated: false, available: false };
  }

  const sourceRecord = toRecord(source);
  const list = Array.isArray(source)
    ? source
    : Array.isArray(sourceRecord?.entries)
      ? sourceRecord.entries
      : [];

  const entries = list
    .map((item) => normalizeDiagnosticEntry(item))
    .filter((item): item is DiagnosticEntry => item !== null)
    .slice(0, MAX_DIAGNOSTIC_ROWS);

  const rawCountValue =
    toFiniteNumber(sourceRecord?.count) ?? (Array.isArray(source) ? source.length : list.length);
  const rawCount = toNonNegativeInteger(rawCountValue);
  const inferredTruncated = toBoolean(sourceRecord?.truncated) ?? rawCount > entries.length;

  return {
    count: rawCount,
    entries,
    truncated: inferredTruncated,
    available: true
  };
}

function extractDiagnostics(summary: Summary | SummaryV2): DiagnosticsData {
  const root = summary as unknown as Record<string, unknown>;
  const runtimeSignals = toRecord(root.runtimeSignals);
  if (runtimeSignals) {
    const consoleSignals = toRecord(runtimeSignals.console);
    const jsSignals = toRecord(runtimeSignals.jsErrors);

    const consoleEntries = Array.isArray(consoleSignals?.messages) ? consoleSignals.messages : [];
    const jsEntries = Array.isArray(jsSignals?.errors) ? jsSignals.errors : [];

    const consoleErrors = extractDiagnosticBucket({
      count: toNonNegativeInteger(
        toFiniteNumber(consoleSignals?.errorCount) ??
          toFiniteNumber(consoleSignals?.total) ??
          consoleEntries.length
      ),
      truncated: toNonNegativeInteger(toFiniteNumber(consoleSignals?.dropped) ?? 0) > 0,
      entries: consoleEntries
    });
    const jsErrors = extractDiagnosticBucket({
      count: toNonNegativeInteger(toFiniteNumber(jsSignals?.total) ?? jsEntries.length),
      truncated: toNonNegativeInteger(toFiniteNumber(jsSignals?.dropped) ?? 0) > 0,
      entries: jsEntries
    });

    return {
      consoleErrors,
      jsErrors,
      available: true
    };
  }

  const perf = summary.performance;
  const perfRecord = perf ? (perf as unknown as Record<string, unknown>) : null;
  const diagnosticsRecord = toRecord(pickField(perfRecord, ["diagnostics"]));

  const consoleLegacy = toRecord(diagnosticsRecord?.consoleErrors);
  const jsLegacy = toRecord(diagnosticsRecord?.jsErrors);

  const consoleSource = consoleLegacy
    ? {
        count:
          toFiniteNumber(consoleLegacy.total) ??
          toFiniteNumber(consoleLegacy.count) ??
          (Array.isArray(consoleLegacy.entries) ? consoleLegacy.entries.length : 0),
        truncated: toBoolean(consoleLegacy.truncated) ?? false,
        entries: Array.isArray(consoleLegacy.entries) ? consoleLegacy.entries : []
      }
    : undefined;
  const jsSource = jsLegacy
    ? {
        count:
          toFiniteNumber(jsLegacy.total) ??
          toFiniteNumber(jsLegacy.count) ??
          (Array.isArray(jsLegacy.entries) ? jsLegacy.entries.length : 0),
        truncated: toBoolean(jsLegacy.truncated) ?? false,
        entries: Array.isArray(jsLegacy.entries) ? jsLegacy.entries : []
      }
    : undefined;

  const consoleErrors = extractDiagnosticBucket(consoleSource);
  const jsErrors = extractDiagnosticBucket(jsSource);

  return {
    consoleErrors,
    jsErrors,
    available: consoleErrors.available || jsErrors.available
  };
}

function normalizeResourceType(raw: string): ResourceSlice["type"] {
  const normalized = raw.toLowerCase();
  if (normalized.includes("script") || normalized === "js" || normalized.includes("javascript")) {
    return "JS";
  }
  if (normalized.includes("style") || normalized === "css") {
    return "CSS";
  }
  if (normalized.includes("image") || normalized.includes("img")) {
    return "Image";
  }
  if (normalized.includes("font")) {
    return "Font";
  }
  return "Other";
}

function extractResourceBreakdown(summary: Summary | SummaryV2): ResourceBreakdownData {
  const root = summary as unknown as Record<string, unknown>;
  const runtimeSignals = toRecord(root.runtimeSignals);
  const runtimeNetwork = toRecord(runtimeSignals?.network);
  if (runtimeNetwork) {
    const rawBreakdown = toRecord(runtimeNetwork.resourceTypeBreakdown);
    const breakdownEntries = rawBreakdown ? Object.entries(rawBreakdown) : [];
    const byType = new Map<ResourceSlice["type"], { requests: number }>([
      ["JS", { requests: 0 }],
      ["CSS", { requests: 0 }],
      ["Image", { requests: 0 }],
      ["Font", { requests: 0 }],
      ["Other", { requests: 0 }]
    ]);

    for (const [typeName, countLike] of breakdownEntries) {
      const normalizedType = normalizeResourceType(typeName);
      const count = toNonNegativeInteger(toFiniteNumber(countLike) ?? 0);
      const bucket = byType.get(normalizedType);
      if (bucket) {
        bucket.requests += count;
      }
    }

    const breakdownRequestTotal = Array.from(byType.values()).reduce(
      (total, bucket) => total + bucket.requests,
      0
    );
    const totalRequests = toNonNegativeInteger(
      toFiniteNumber(runtimeNetwork.totalRequests) ?? breakdownRequestTotal
    );
    const transferSizeBytes = toNonNegativeNumber(
      toFiniteNumber(runtimeNetwork.transferSizeBytes) ?? 0
    );
    const requestDenominator = breakdownRequestTotal > 0 ? breakdownRequestTotal : totalRequests;

    const slices: ResourceSlice[] = Array.from(byType.entries()).map(([type, bucket]) => {
      const inferredBytes =
        requestDenominator > 0 ? (transferSizeBytes * bucket.requests) / requestDenominator : 0;
      return {
        type,
        bytes: toNonNegativeNumber(inferredBytes),
        requests: toNonNegativeInteger(bucket.requests)
      };
    });

    return {
      slices,
      totalBytes: transferSizeBytes,
      totalRequests,
      truncated: false,
      available: true
    };
  }

  const perf = summary.performance;
  const perfRecord = perf ? (perf as unknown as Record<string, unknown>) : null;
  const diagnosticsRecord = toRecord(pickField(perfRecord, ["diagnostics"]));
  const legacyResource = toRecord(diagnosticsRecord?.resourceBreakdown);

  if (!legacyResource) {
    return { slices: [], totalBytes: 0, totalRequests: 0, truncated: false, available: false };
  }

  const items = Array.isArray(legacyResource.items)
    ? legacyResource.items
        .map((item) => toRecord(item))
        .filter((item): item is Record<string, unknown> => item !== null)
    : [];
  const byType = new Map<ResourceSlice["type"], { bytes: number; requests: number }>([
    ["JS", { bytes: 0, requests: 0 }],
    ["CSS", { bytes: 0, requests: 0 }],
    ["Image", { bytes: 0, requests: 0 }],
    ["Font", { bytes: 0, requests: 0 }],
    ["Other", { bytes: 0, requests: 0 }]
  ]);

  for (const item of items) {
    const typeRaw = toStringValue(item.type) ?? toStringValue(item.resourceType) ?? "other";
    const normalizedType = normalizeResourceType(typeRaw);
    const bytes = toNonNegativeNumber(
      toFiniteNumber(item.transferSize) ?? toFiniteNumber(item.bytes) ?? 0
    );
    const requests = toNonNegativeInteger(
      toFiniteNumber(item.requestCount) ?? toFiniteNumber(item.count) ?? 0
    );

    const bucket = byType.get(normalizedType);
    if (bucket) {
      bucket.bytes += bytes;
      bucket.requests += requests;
    }
  }

  const slices: ResourceSlice[] = Array.from(byType.entries()).map(([type, totals]) => ({
    type,
    bytes: toNonNegativeNumber(totals.bytes),
    requests: toNonNegativeInteger(totals.requests)
  }));

  const computedBytes = toNonNegativeNumber(
    slices.reduce((total, slice) => total + slice.bytes, 0)
  );
  const computedRequests = toNonNegativeInteger(
    slices.reduce((total, slice) => total + slice.requests, 0)
  );
  const declaredBytes = toNonNegativeNumber(
    toFiniteNumber(legacyResource.totalBytes) ?? computedBytes
  );
  const declaredRequests = toNonNegativeInteger(
    toFiniteNumber(legacyResource.totalRequests) ?? computedRequests
  );
  const truncated = toBoolean(legacyResource.truncated) ?? false;

  return {
    slices,
    totalBytes: declaredBytes,
    totalRequests: declaredRequests,
    truncated,
    available: true
  };
}

export function renderReportTemplate(
  view: ReportViewModel,
  rebaseAssetPath?: (assetPath: string) => string
): string {
  const summary = view.summary;
  const a11y = summary.a11y;
  const perf = summary.performance;
  const visual = summary.visual;
  const screenshots = Array.isArray(summary.screenshots) ? summary.screenshots : [];
  const diagnostics = extractDiagnostics(summary);
  const resources = extractResourceBreakdown(summary);
  const root = summary as unknown as Record<string, unknown>;
  const runtimeSignals = toRecord(root.runtimeSignals);
  const runtimeNetwork = toRecord(runtimeSignals?.network);
  const insightsRecord = toRecord(view.insights as unknown as Record<string, unknown> | null);
  const insightRecommendations = Array.isArray(insightsRecord?.recommendations)
    ? insightsRecord.recommendations
        .map((entry) => toRecord(entry))
        .filter((entry): entry is Record<string, unknown> => entry !== null)
    : [];

  const a11yRows = a11y
    ? `
      <tr><th scope="row">Total violations</th><td>${a11y.violations}</td></tr>
      <tr><th scope="row">Critical</th><td>${a11y.countsByImpact.critical}</td></tr>
      <tr><th scope="row">Serious</th><td>${a11y.countsByImpact.serious}</td></tr>
      <tr><th scope="row">Moderate</th><td>${a11y.countsByImpact.moderate}</td></tr>
      <tr><th scope="row">Minor</th><td>${a11y.countsByImpact.minor}</td></tr>
    `
    : `<tr><td colspan="2">Skipped</td></tr>`;

  const categoryScores = perf?.categoryScores;
  const scoreMarkup = [
    renderScore("Performance", categoryScores?.performance, "performance"),
    renderScore("Accessibility", categoryScores?.accessibility, "accessibility"),
    renderScore("Best Practices", categoryScores?.bestPractices, "best-practices"),
    renderScore("SEO", categoryScores?.seo, "seo")
  ].join("");
  const perfRecord = perf ? (perf as unknown as Record<string, unknown>) : null;
  const perfMetrics = toRecord(perfRecord?.metrics);
  const perfExtended = toRecord(perfRecord?.extendedMetrics);
  const vitalValues = {
    fcp: firstFiniteNumber(perfExtended?.fcpMs, perfMetrics?.fcpMs, perfRecord?.fcpMs),
    lcp: firstFiniteNumber(perfMetrics?.lcpMs, perfExtended?.lcpMs, perfRecord?.lcpMs),
    cls: firstFiniteNumber(perfMetrics?.cls, perfExtended?.cls, perfRecord?.cls),
    tbt: firstFiniteNumber(perfMetrics?.tbtMs, perfExtended?.tbtMs, perfRecord?.tbtMs),
    ttfb: firstFiniteNumber(perfExtended?.ttfbMs, perfMetrics?.ttfbMs, perfRecord?.ttfbMs)
  };

  const vitalsMarkup = VITAL_DEFINITIONS.map((def) =>
    renderVitalRow(def, vitalValues[def.id as keyof typeof vitalValues])
  ).join("");
  const gaugeDetailsMarkup = `
    <article id="gauge-detail-performance" class="gauge-detail card" hidden aria-live="polite">
      <h3>Performance Score Breakdown</h3>
      <ul class="breakdown-list">
        <li>Performance score: <strong>${categoryScores?.performance !== undefined ? `${Math.round(categoryScores.performance * 100)}/100` : "n/a"}</strong></li>
        <li>LCP: <strong>${escapeHtml(formatMs(vitalValues.lcp))}</strong>, CLS: <strong>${escapeHtml(formatRatio(vitalValues.cls))}</strong>, TBT: <strong>${escapeHtml(formatMs(vitalValues.tbt))}</strong></li>
        <li>FCP: <strong>${escapeHtml(formatMs(vitalValues.fcp))}</strong>, TTFB: <strong>${escapeHtml(formatMs(vitalValues.ttfb))}</strong></li>
        <li>Budget checks: <strong>${perf?.budgetResults ? `${perf.budgetResults.performance ? "Performance pass" : "Performance fail"}, ${perf.budgetResults.lcp ? "LCP pass" : "LCP fail"}, ${perf.budgetResults.cls ? "CLS pass" : "CLS fail"}, ${perf.budgetResults.tbt ? "TBT pass" : "TBT fail"}` : "n/a"}</strong></li>
      </ul>
    </article>
    <article id="gauge-detail-accessibility" class="gauge-detail card" hidden aria-live="polite">
      <h3>Accessibility Score Breakdown</h3>
      <ul class="breakdown-list">
        <li>Accessibility score: <strong>${categoryScores?.accessibility !== undefined ? `${Math.round(categoryScores.accessibility * 100)}/100` : "n/a"}</strong></li>
        <li>Total violations: <strong>${a11y ? `${a11y.violations}` : "n/a"}</strong></li>
        <li>Critical/Serious: <strong>${a11y ? `${a11y.countsByImpact.critical}/${a11y.countsByImpact.serious}` : "n/a"}</strong></li>
        <li>Moderate/Minor: <strong>${a11y ? `${a11y.countsByImpact.moderate}/${a11y.countsByImpact.minor}` : "n/a"}</strong></li>
      </ul>
    </article>
    <article id="gauge-detail-best-practices" class="gauge-detail card" hidden aria-live="polite">
      <h3>Best Practices Score Breakdown</h3>
      <ul class="breakdown-list">
        <li>Best practices score: <strong>${categoryScores?.bestPractices !== undefined ? `${Math.round(categoryScores.bestPractices * 100)}/100` : "n/a"}</strong></li>
        <li>Console errors: <strong>${diagnostics.consoleErrors.count}</strong></li>
        <li>JavaScript runtime errors: <strong>${diagnostics.jsErrors.count}</strong></li>
        <li>Failed network requests: <strong>${runtimeNetwork ? `${toNonNegativeInteger(toFiniteNumber(runtimeNetwork.failedRequests) ?? 0)}` : "n/a"}</strong></li>
      </ul>
    </article>
    <article id="gauge-detail-seo" class="gauge-detail card" hidden aria-live="polite">
      <h3>SEO Score Breakdown</h3>
      <ul class="breakdown-list">
        <li>SEO score: <strong>${categoryScores?.seo !== undefined ? `${Math.round(categoryScores.seo * 100)}/100` : "n/a"}</strong></li>
        <li>Total requests: <strong>${runtimeNetwork ? `${toNonNegativeInteger(toFiniteNumber(runtimeNetwork.totalRequests) ?? 0)}` : "n/a"}</strong></li>
        <li>Transfer size: <strong>${runtimeNetwork ? `${escapeHtml(formatBytes(toFiniteNumber(runtimeNetwork.transferSizeBytes) ?? 0))}` : "n/a"}</strong></li>
        <li>Top opportunity: <strong>${perf?.opportunities?.[0] ? escapeHtml(perf.opportunities[0].title) : "n/a"}</strong></li>
      </ul>
    </article>
  `;

  const screenshotCards = screenshots.map((shot) => {
    const screenshotPath = normalizeAssetPath(shot.path, rebaseAssetPath);
    return `
      <article class="capture-card card">
        <div class="capture-visual">
          ${
            screenshotPath
              ? renderZoomableImage(screenshotPath, `${shot.name} Playwright screenshot`)
              : `<div class="image-fallback">Screenshot unavailable</div>`
          }
        </div>
        <div class="capture-meta">
          <h3>${escapeHtml(shot.name)}</h3>
          <p class="capture-url">${escapeHtml(shot.url)}</p>
          <p class="capture-path">${escapeHtml(shot.path)}</p>
        </div>
      </article>
    `;
  });
  const screenshotCardsVisible =
    screenshotCards.length > 0
      ? screenshotCards.slice(0, GALLERY_VISIBLE_COUNT).join("")
      : `<p class="muted">No Playwright screenshots were captured.</p>`;
  const screenshotCardsOverflow = renderGalleryOverflow(
    screenshotCards,
    "screenshots",
    "capture-gallery"
  );

  // Opportunities.
  const opportunityRows =
    perf?.opportunities && perf.opportunities.length > 0
      ? perf.opportunities
          .map(
            (opportunity) => `
              <tr>
                <td>
                  <div class="opportunity-title">${escapeHtml(opportunity.title)}</div>
                  <div class="opportunity-id">${escapeHtml(opportunity.id)}</div>
                </td>
                <td>${formatNumber(opportunity.score * 100, 0)}</td>
                <td>${escapeHtml(
                  opportunity.estimatedSavingsMs !== null
                    ? `${Math.round(opportunity.estimatedSavingsMs)} ms`
                    : "n/a"
                )}</td>
                <td>${escapeHtml(
                  opportunity.estimatedSavingsBytes !== null
                    ? formatBytes(opportunity.estimatedSavingsBytes)
                    : "n/a"
                )}</td>
                <td>${escapeHtml(opportunity.displayValue || "n/a")}</td>
              </tr>
            `
          )
          .join("")
      : `<tr><td colspan="5">No opportunities captured.</td></tr>`;

  // A11y details.
  const a11yDetails = a11y?.details ?? [];
  const a11yViolationsMarkup =
    a11yDetails.length > 0
      ? a11yDetails
          .map((violation) => {
            const impact = violation.impact ? violation.impact.toLowerCase() : "unknown";
            const wcagTags =
              violation.wcagTags.length > 0
                ? violation.wcagTags
                    .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
                    .join("")
                : `<span class="muted">No WCAG tags</span>`;
            const nodeRows =
              violation.nodes.length > 0
                ? violation.nodes
                    .map(
                      (node) => `
                        <li>
                          <div class="node-target">${escapeHtml(node.target.join(" "))}</div>
                          ${
                            node.failureSummary
                              ? `<div class="node-summary">${escapeHtml(node.failureSummary)}</div>`
                              : ""
                          }
                        </li>
                      `
                    )
                    .join("")
                : "<li>No impacted nodes were retained.</li>";

            return `
              <details class="violation-item">
                <summary>
                  <span class="rule-id">${escapeHtml(violation.id)}</span>
                  <span class="impact-badge ${escapeHtml(impact)}">${escapeHtml(impact)}</span>
                  <span class="node-count">${violation.nodes.length} nodes</span>
                </summary>
                <div class="violation-content">
                  <p>${escapeHtml(violation.description || "No description provided.")}</p>
                  <div class="violation-tags">${wcagTags}</div>
                  <p class="violation-help">
                    <strong>Fix guidance:</strong> ${escapeHtml(violation.help || "No guidance provided.")}
                    ${
                      violation.helpUrl
                        ? ` <a href="${escapeHtml(violation.helpUrl)}" target="_blank" rel="noopener noreferrer">Reference</a>`
                        : ""
                    }
                  </p>
                  <ul class="node-list">${nodeRows}</ul>
                </div>
              </details>
            `;
          })
          .join("")
      : `<p class="muted">No accessibility violations captured.</p>`;

  // Visual block.
  const visualCards =
    visual && visual.results.length > 0
      ? visual.results.map((result) => {
          const unverified = visual.failed && isUnverifiedComparison(result);
          const mismatch =
            result.mismatchRatio !== null ? formatRatio(result.mismatchRatio) : "n/a";
          const baselinePath = normalizeAssetPath(result.baselinePath, rebaseAssetPath);
          const currentPath = normalizeAssetPath(result.currentPath, rebaseAssetPath);
          const diffPath = normalizeAssetPath(result.diffPath, rebaseAssetPath);
          return `
            <article class="visual-card card">
              <header>
                <h3>${escapeHtml(result.name)}</h3>
                <div class="visual-meta">${statusPill(unverified ? "fail" : result.status)}${
                  result.engine ? `<span>${escapeHtml(result.engine)}</span>` : ""
                }</div>
              </header>
              ${unverified ? "<p>Baseline integrity check failed. Restore the reviewed image and manifest before comparing.</p>" : ""}
              ${
                !unverified && baselinePath && currentPath
                  ? `<details class="comparison-preview">
                <summary>Compare images</summary>
                <wqg-compare data-baseline-help="Extract the downloaded report into its original output directory in the checkout containing the reviewed baselines.">
                  <img slot="baseline" loading="lazy" src="${escapeHtml(baselinePath)}" alt="${escapeHtml(result.name)} baseline">
                  <img slot="current" loading="lazy" src="${escapeHtml(currentPath)}" alt="${escapeHtml(result.name)} current">
                </wqg-compare>
              </details>`
                  : ""
              }
              <div class="visual-grid">
                <figure>
                  ${
                    baselinePath
                      ? renderZoomableImage(baselinePath, `${result.name} baseline screenshot`)
                      : `<div class="image-fallback">Baseline unavailable</div>`
                  }
                  <figcaption>Baseline</figcaption>
                </figure>
                <figure>
                  ${
                    currentPath
                      ? renderZoomableImage(currentPath, `${result.name} current screenshot`)
                      : `<div class="image-fallback">Current unavailable</div>`
                  }
                  <figcaption>Current</figcaption>
                </figure>
                <figure>
                  ${
                    diffPath
                      ? renderZoomableImage(diffPath, `${result.name} visual diff`)
                      : `<div class="image-fallback">Diff unavailable</div>`
                  }
                  <figcaption>Diff</figcaption>
                </figure>
              </div>
              <p class="visual-ratio">Mismatch ratio: <strong>${escapeHtml(mismatch)}</strong></p>
            </article>
          `;
        })
      : [];
  const visualCardsVisible =
    visualCards.length > 0
      ? visualCards.slice(0, GALLERY_VISIBLE_COUNT).join("")
      : `<p class="muted">Visual diff step skipped or no results captured.</p>`;
  const visualCardsOverflow = renderGalleryOverflow(
    visualCards,
    "visual comparisons",
    "visual-list"
  );

  // Runtime diagnostics.
  const consoleRows =
    diagnostics.consoleErrors.entries.length > 0
      ? diagnostics.consoleErrors.entries
          .map(
            (entry) => `
              <tr>
                <td>${escapeHtml(entry.message)}</td>
                <td>${escapeHtml(entry.source ?? "n/a")}</td>
                <td>${escapeHtml(entry.location ?? "n/a")}</td>
              </tr>
            `
          )
          .join("")
      : `<tr><td colspan="3">No console error details available.</td></tr>`;

  const jsRows =
    diagnostics.jsErrors.entries.length > 0
      ? diagnostics.jsErrors.entries
          .map(
            (entry) => `
              <tr>
                <td>${escapeHtml(entry.message)}</td>
                <td>${escapeHtml(entry.source ?? "n/a")}</td>
                <td>${escapeHtml(entry.location ?? "n/a")}</td>
              </tr>
            `
          )
          .join("")
      : `<tr><td colspan="3">No JavaScript runtime error details available.</td></tr>`;

  // Resource chart.
  const resourceTotal = resources.totalBytes > 0 ? resources.totalBytes : 0;
  const resourceBar = resources.available
    ? resources.slices
        .map((slice) => {
          const percent =
            resourceTotal > 0 ? clamp((slice.bytes / resourceTotal) * 100, 0, 100) : 0;
          const percentLabel = `${formatNumber(percent, 1)}%`;
          const tooltipLabel = `${slice.type}: ${formatBytes(slice.bytes)} · ${formatNumber(
            slice.requests,
            0
          )} requests · ${percentLabel}`;
          return `<span class="resource-segment ${slice.type.toLowerCase()}" style="width:${percent.toFixed(
            1
          )}%" title="${escapeHtml(tooltipLabel)}"></span>`;
        })
        .join("")
    : "";

  const resourceRows = resources.available
    ? resources.slices
        .map(
          (slice) => `
            <tr>
              <th>${slice.type}</th>
              <td>${escapeHtml(formatBytes(slice.bytes))}</td>
              <td>${formatNumber(slice.requests, 0)}</td>
              <td>${resourceTotal > 0 ? formatNumber((slice.bytes / resourceTotal) * 100, 1) : "0.0"}%</td>
            </tr>
          `
        )
        .join("")
    : `<tr><td colspan="4">Resource breakdown not available in summary data.</td></tr>`;
  const resourceLegend = resources.available
    ? resources.slices
        .map(
          (slice) => `
              <div class="resource-legend-item">
                <span class="resource-legend-swatch ${slice.type.toLowerCase()}"></span>
                <span>${slice.type}</span>
              </div>
            `
        )
        .join("")
    : "";

  const insightMarkup =
    insightRecommendations.length > 0
      ? insightRecommendations
          .slice(0, 10)
          .map((insight, index) => {
            const title = toStringValue(insight.title) ?? `Recommendation ${index + 1}`;
            const source = toStringValue(insight.source) ?? "unknown";
            const severity = (toStringValue(insight.severity) ?? "low").toLowerCase();
            const why = toStringValue(insight.why);
            const expectedImpact = toStringValue(insight.expectedImpact);
            const remediationList = Array.isArray(insight.remediation)
              ? insight.remediation
                  .map((step) => toStringValue(step))
                  .filter((step): step is string => Boolean(step))
                  .map((step) => `<li>${escapeHtml(step)}</li>`)
                  .join("")
              : "";
            const evidenceList = Array.isArray(insight.evidence)
              ? insight.evidence
                  .map((item) => toStringValue(item))
                  .filter((item): item is string => Boolean(item))
                  .map((item) => `<li>${escapeHtml(item)}</li>`)
                  .join("")
              : "";
            return `
              <details class="violation-item">
                <summary>
                  <span class="rule-id">${escapeHtml(title)}</span>
                  <span class="impact-badge ${escapeHtml(severity)}">${escapeHtml(severity)}</span>
                  <span class="node-count">${escapeHtml(source)}</span>
                </summary>
                <div class="violation-content">
                  ${why ? `<p>${escapeHtml(why)}</p>` : ""}
                  ${expectedImpact ? `<p>${escapeHtml(expectedImpact)}</p>` : ""}
                  ${
                    evidenceList.length > 0
                      ? `<p><strong>Evidence</strong></p><ul class="node-list">${evidenceList}</ul>`
                      : ""
                  }
                  ${
                    remediationList.length > 0
                      ? `<p><strong>Remediation</strong></p><ul class="node-list">${remediationList}</ul>`
                      : ""
                  }
                </div>
              </details>
            `;
          })
          .join("")
      : "";

  const isAggregateView = Boolean(view.aggregate && view.aggregate.pageCount > 1);
  const headerTargetMarkup = escapeHtml(view.displayTarget);
  const verdict = view.overallStatus === "pass" ? "Audit passed" : "Audit failed";
  const hasFindings = insightRecommendations.length > 0 || view.trendInsights.length > 0;
  const budgetChecks = Object.values(perf?.budgetResults ?? {});
  const comparisons =
    visual?.results.filter((result) => result.status === "diffed" && result.mismatchRatio !== null)
      .length ?? 0;
  const checks = [
    [
      "playwright",
      "Browser",
      "playwright-captures",
      `${screenshots.length} screenshot${screenshots.length === 1 ? "" : "s"}`
    ],
    [
      "a11y",
      "Accessibility",
      "accessibility-violations",
      a11y ? `${a11y.violations} violation${a11y.violations === 1 ? "" : "s"}` : null
    ],
    [
      "perf",
      "Performance",
      "core-web-vitals",
      budgetChecks.length
        ? `${budgetChecks.filter(Boolean).length} of ${budgetChecks.length} budgets met`
        : null
    ],
    [
      "visual",
      "Visual comparison",
      "visual-comparisons",
      visual ? `${comparisons} of ${visual.results.length} images compared` : null
    ]
  ] as const;
  const checkRows = checks
    .map(([key, label, detail, observation]) => {
      const pages = isAggregateView ? view.aggregate!.pages : null;
      const findings = pages
        ? pages.some((page) => page.steps[key] !== "skipped" && hasCheckFindings(page.details, key))
        : hasCheckFindings(summary, key);
      const status = view.steps[key] === "pass" && findings ? "warning" : view.steps[key];
      const evidence = pages
        ? `${pages.filter((page) => page.steps[key] !== "skipped").length} of ${pages.length} pages checked`
        : status === "skipped"
          ? null
          : observation;
      const target = pages ? "target-coverage" : detail;
      const name =
        status === "fail" || status === "warning" ? `<a href="#${target}">${label}</a>` : label;
      return `<tr><th scope="row">${name}</th><td>${statusPill(status)}</td><td>${evidence ?? "Not measured"}</td></tr>`;
    })
    .join("");
  const targetCoverageRows = isAggregateView
    ? view
        .aggregate!.pages.map((page) => {
          const name = escapeHtml(page.name);
          const report = page.artifacts?.report;
          const link =
            report && /^pages\/[\w-]+\/report\.html$/.test(report)
              ? `<a href="${escapeHtml(rebaseAssetPath?.(report) ?? report)}">${name}</a>`
              : name;
          return `
            <tr>
              <th scope="row">${link}</th>
              <td>${escapeHtml(page.url)}</td>
              <td>${statusPill(page.overallStatus)}</td>
              <td>${page.metrics.a11yViolations}</td>
              <td>${page.metrics.performanceScore === null ? "n/a" : formatNumber(page.metrics.performanceScore * 100, 0)}</td>
              <td>${page.durationMs}</td>
            </tr>
          `;
        })
        .join("")
    : "";
  const targetCoverageSection = isAggregateView
    ? `
        <section id="target-coverage" class="section card" data-view-section="simple">
          <h2>Audited pages</h2>
          <p class="muted">
            ${view.aggregate!.failedPages} of ${view.aggregate!.pageCount} pages failed. Scores and diagnostics below are for
            <strong>${escapeHtml(view.aggregate!.primaryPageName ?? "default")}</strong> (${escapeHtml(view.aggregate!.primaryPageUrl)}).
          </p>
          <div class="table-scroll" tabindex="0" role="region" aria-label="Audited pages"><table data-target-coverage-table="true">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col">URL</th>
                <th scope="col">Status</th>
                <th scope="col">A11y Violations</th>
                <th scope="col">Perf Score</th>
                <th scope="col">Duration (ms)</th>
              </tr>
            </thead>
            <tbody>
              ${targetCoverageRows}
            </tbody>
          </table></div>
        </section>
      `
    : "";
  const trendInsightMarkup =
    view.trendInsights.length > 0
      ? `
          <div class="trend-insight-group">
            <h3>Trends</h3>
            ${view.trendInsights
              .map(
                (insight) => `
                  <article class="violation-item">
                    <div class="violation-content">
                      <p>
                        <span class="rule-id">${escapeHtml(insight.title)}</span>
                        <span class="impact-badge ${escapeHtml(insight.severity)}">${escapeHtml(insight.severity)}</span>
                        <span class="node-count">trend</span>
                      </p>
                      <p>${escapeHtml(insight.recommendation)}</p>
                    </div>
                  </article>
                `
              )
              .join("")}
          </div>
        `
      : "";

  return `<!doctype html>
<html lang="en" data-report-view="detailed">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Web Quality Gatekeeper Report</title>
  <link rel="icon" type="image/svg+xml" href="${gatekeeperLogoUrl}" />
  <meta name="application-name" content="Web Quality Gatekeeper" />
  <style>${reportStyles}</style>
</head>
<body>
  <a class="skip" href="#overview">Skip to results</a>
  <header class="report-bar">
    <a class="brand" href="#overview">
      <img class="gate-mark" src="${gatekeeperLogoUrl}" alt="" width="24" height="24" />
      Web Quality Gatekeeper
    </a>
    <div class="report-actions">
      <button id="mobile-sections" type="button" aria-expanded="false" aria-controls="report-sections">Sections</button>
      <details class="menu"><summary>Tools</summary><div class="menu-panel">
        <button id="copy-summary" type="button">Copy summary</button>
        <button id="theme-toggle" type="button" aria-pressed="false">Dark mode</button>
        <button id="shortcuts-toggle" type="button" aria-controls="shortcuts-overlay" aria-expanded="false" aria-haspopup="dialog">Keyboard shortcuts</button>
      </div></details>
    </div>
  </header>
  <div class="report-layout">
    <aside id="report-sections">
      <nav aria-label="Report sections">
        <h2>Run details</h2>
      <ul class="jump-nav-list">
        <li data-view-nav="simple"><a class="jump-nav-link" href="#overview">Check results</a></li>
        ${hasFindings ? '<li data-view-nav="simple"><a class="jump-nav-link" href="#action-plan">Findings</a></li>' : ""}
        ${isAggregateView ? '<li data-view-nav="simple"><a class="jump-nav-link" href="#target-coverage">Targets</a></li>' : ""}
        <li data-view-nav="simple"><a class="jump-nav-link" href="#category-scores">Lighthouse scores</a></li>
        <li data-view-nav="simple"><a class="jump-nav-link" href="#core-web-vitals">Lab timings</a></li>
        <li data-view-nav="simple"><a class="jump-nav-link" href="#playwright-captures">Screenshots</a></li>
        <li data-view-nav="simple"><a class="jump-nav-link" href="#accessibility-summary">Accessibility</a></li>
        <li data-view-nav="detailed"><a class="jump-nav-link" href="#accessibility-violations">Violations</a></li>
        <li data-view-nav="detailed"><a class="jump-nav-link" href="#lighthouse-opportunities">Opportunities</a></li>
        <li data-view-nav="detailed"><a class="jump-nav-link" href="#visual-comparisons">Visual</a></li>
        <li data-view-nav="detailed"><a class="jump-nav-link" href="#runtime-errors">Runtime</a></li>
        <li data-view-nav="detailed"><a class="jump-nav-link" href="#resource-breakdown">Resources</a></li>
      </ul>
      </nav>
      <div class="view-toggle-group" role="group" aria-label="Report view">
        <button class="view-toggle" data-view-mode="simple" type="button" aria-pressed="false">Summary</button>
        <button class="view-toggle" data-view-mode="detailed" type="button" aria-pressed="true">Diagnostics</button>
      </div>
    </aside>
    <main>
    <section id="overview" class="overview" tabindex="-1" data-view-section="simple">
      <h1 class="target">${headerTargetMarkup}</h1>
      <p class="run-meta"><span class="verdict ${view.overallStatus}">${verdict}</span>
        <time data-iso="${escapeHtml(view.startedAt)}" datetime="${escapeHtml(view.startedAt)}">${escapeHtml(view.startedAt)}</time>
        <span>${formatNumber(view.durationMs / 1000, 2)} s</span>
      </p>
      <h2>Check results</h2>
      <table class="checks" aria-label="Check results">
        <thead><tr><th scope="col">Check</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead>
        <tbody>${checkRows}</tbody>
      </table>
    </section>
    ${
      hasFindings
        ? `<section id="action-plan" class="section" data-view-section="simple">
      <h2>Findings</h2>${insightMarkup}${trendInsightMarkup}
    </section>`
        : ""
    }
    ${targetCoverageSection}

    <div class="measurements">
    <section id="category-scores" class="section" data-view-section="simple">
      <h2>Lighthouse scores</h2>
      <table class="score-list"><thead><tr><th scope="col">Category</th><th scope="col">Score / 100</th></tr></thead><tbody>${scoreMarkup}</tbody></table>
      ${gaugeDetailsMarkup}
    </section>

    <section id="core-web-vitals" class="section" data-view-section="simple">
      <h2>Lab timings</h2>
      <table class="timings">
        <caption class="sr-only">Lighthouse lab measurements and reference thresholds. The performance score breakdown lists the configured budget results.</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">Value</th><th scope="col">Good limit</th><th scope="col">Rating</th></tr></thead>
        <tbody>${vitalsMarkup}</tbody>
      </table>
    </section>

    </div>
    <section id="playwright-captures" class="section" data-view-section="simple">
      <h2>Screenshots</h2>
      <div class="capture-gallery">
        ${screenshotCardsVisible}
      </div>
      ${screenshotCardsOverflow}
    </section>

    <div id="accessibility-summary" class="section card" data-view-section="simple">
      <h2>Accessibility</h2>
      <table>
        <tbody>
          ${a11yRows}
        </tbody>
      </table>
    </div>

    <div id="accessibility-violations" class="section card" data-view-section="detailed">
      <h2>Accessibility violations</h2>
      ${
        a11y?.metadata
          ? `<p class="muted">
              Captured ${a11y.metadata.keptViolations} of ${a11y.metadata.totalViolations} violations.
              ${
                a11y.metadata.droppedViolations > 0
                  ? `Dropped ${a11y.metadata.droppedViolations} violations due to truncation limits.`
                  : ""
              }
              ${
                a11y.metadata.droppedNodes > 0
                  ? `Dropped ${a11y.metadata.droppedNodes} impacted nodes due to truncation limits.`
                  : ""
              }
            </p>`
          : `<p class="muted">Detailed accessibility metadata unavailable.</p>`
      }
      ${a11yViolationsMarkup}
    </div>

    <div id="lighthouse-opportunities" class="section card" data-view-section="detailed">
      <h2>Lighthouse opportunities</h2>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Lighthouse opportunities"><table>
        <thead>
          <tr>
            <th scope="col">Opportunity</th>
            <th scope="col">Score</th>
            <th scope="col">Savings (ms)</th>
            <th scope="col">Savings (bytes)</th>
            <th scope="col">Display value</th>
          </tr>
        </thead>
        <tbody>
          ${opportunityRows}
        </tbody>
      </table></div>
    </div>

    <section id="visual-comparisons" class="section" data-view-section="detailed">
      <h2>Visual comparisons</h2>
      <div class="visual-list">
        ${visualCardsVisible}
      </div>
      ${visualCardsOverflow}
    </section>

    <section id="runtime-errors" class="section card" data-view-section="detailed">
      <h2>Runtime errors</h2>
      ${
        diagnostics.available
          ? ""
          : `<p class="muted">No console or runtime error diagnostics were provided in summary data.</p>`
      }
      <div class="diagnostic-grid">
        <article class="diagnostic-card">
          <h3>Console Errors</h3>
          <div class="diagnostic-count">${diagnostics.consoleErrors.count}</div>
          ${
            diagnostics.consoleErrors.truncated
              ? `<p class="diagnostic-note">Showing ${diagnostics.consoleErrors.entries.length} of ${diagnostics.consoleErrors.count} entries.</p>`
              : `<p class="diagnostic-note">Showing ${diagnostics.consoleErrors.entries.length} entries.</p>`
          }
          <table>
            <thead>
              <tr><th scope="col">Message</th><th scope="col">Source</th><th scope="col">Location</th></tr>
            </thead>
            <tbody>${consoleRows}</tbody>
          </table>
        </article>
        <article class="diagnostic-card">
          <h3>JavaScript Runtime Errors</h3>
          <div class="diagnostic-count">${diagnostics.jsErrors.count}</div>
          ${
            diagnostics.jsErrors.truncated
              ? `<p class="diagnostic-note">Showing ${diagnostics.jsErrors.entries.length} of ${diagnostics.jsErrors.count} entries.</p>`
              : `<p class="diagnostic-note">Showing ${diagnostics.jsErrors.entries.length} entries.</p>`
          }
          <table>
            <thead>
              <tr><th scope="col">Message</th><th scope="col">Source</th><th scope="col">Location</th></tr>
            </thead>
            <tbody>${jsRows}</tbody>
          </table>
        </article>
      </div>
    </section>

    <section id="resource-breakdown" class="section card" data-view-section="detailed">
      <h2>Network resources</h2>
      ${
        resources.available
          ? `<p class="muted">
              Total transfer size: ${escapeHtml(formatBytes(resources.totalBytes))}
              · Total requests: ${formatNumber(resources.totalRequests, 0)}
              ${resources.truncated ? " · Data is truncated." : ""}
            </p>`
          : `<p class="muted">Resource-level transfer data was not provided in summary data.</p>`
      }
      ${
        resources.available && resourceTotal > 0
          ? `<div class="resource-legend" aria-hidden="true">${resourceLegend}</div><div class="resource-stack" aria-hidden="true">${resourceBar}</div>`
          : ""
      }
      <table>
        <thead>
          <tr>
            <th scope="col">Resource type</th>
            <th scope="col">Transfer size</th>
            <th scope="col">Requests</th>
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          ${resourceRows}
        </tbody>
      </table>
    </section>
    </main>
  </div>
  <div id="image-lightbox" class="lightbox" hidden aria-hidden="true">
    <div class="lightbox-backdrop" data-lightbox-close="true"></div>
    <div class="lightbox-dialog" role="dialog" aria-modal="true" aria-label="Image preview">
      <button id="lightbox-close" class="lightbox-close" type="button" data-lightbox-close="true">Close</button>
      <img id="lightbox-image" class="lightbox-image" alt="" />
      <div id="lightbox-caption" class="lightbox-caption"></div>
    </div>
  </div>
  <div id="shortcuts-overlay" class="lightbox" hidden aria-hidden="true">
    <div class="lightbox-backdrop" data-shortcuts-close="true"></div>
    <div class="lightbox-dialog" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <button class="lightbox-close" type="button" data-shortcuts-close="true">Close</button>
      <h2 style="margin:0 0 16px;font-size:18px;">Keyboard Shortcuts</h2>
      <table>
        <tbody>
          <tr><th scope="row"><kbd>?</kbd></th><td>Show shortcuts</td></tr>
          <tr><th scope="row"><kbd>t</kbd></th><td>Toggle dark / light mode</td></tr>
          <tr><th scope="row"><kbd>s</kbd></th><td>Show summary</td></tr>
          <tr><th scope="row"><kbd>d</kbd></th><td>Show diagnostics</td></tr>
          <tr><th scope="row"><kbd>c</kbd></th><td>Copy report summary</td></tr>
          <tr><th scope="row"><kbd>Esc</kbd></th><td>Close overlays</td></tr>
        </tbody>
      </table>
    </div>
  </div>
  <script>
    ${visual?.results.some((result) => result.baselinePath && result.currentPath) ? comparisonScript : ""}
    (() => {
      const themeKey = "wqg-theme";
      const viewKey = "wqg-view";
      const root = document.documentElement;
      const themeButton = document.getElementById("theme-toggle");
      const shortcutsButton = document.getElementById("shortcuts-toggle");
      const copyButton = document.getElementById("copy-summary");
      const viewButtons = Array.from(document.querySelectorAll("[data-view-mode]"));
      const gaugeButtons = Array.from(document.querySelectorAll("[data-gauge-key]"));
      const gaugePanels = Array.from(document.querySelectorAll(".gauge-detail"));
      const zoomTriggers = Array.from(document.querySelectorAll(".zoom-trigger"));
      const lightbox = document.getElementById("image-lightbox");
      const lightboxImage = document.getElementById("lightbox-image");
      const lightboxCaption = document.getElementById("lightbox-caption");
      const lightboxClose = document.getElementById("lightbox-close");
      const shortcutsOverlay = document.getElementById("shortcuts-overlay");
      let lastFocused = null;
      if (!themeButton) return;

      /* ---- Theme ---- */
      const applyTheme = (theme) => {
        if (theme === "dark") {
          root.setAttribute("data-theme", "dark");
          themeButton.setAttribute("aria-pressed", "true");
        } else {
          root.removeAttribute("data-theme");
          themeButton.setAttribute("aria-pressed", "false");
        }
      };

      /* ---- View toggle ---- */
      const applyView = (view) => {
        const mode = view === "simple" ? "simple" : "detailed";
        root.setAttribute("data-report-view", mode);
        viewButtons.forEach((button) => {
          const pressed = button.getAttribute("data-view-mode") === mode;
          button.setAttribute("aria-pressed", pressed ? "true" : "false");
        });
      };

      const readPreference = (key) => {
        try { return localStorage.getItem(key); } catch { return null; }
      };
      const savePreference = (key, value) => {
        try { localStorage.setItem(key, value); } catch { return; }
      };
      const storedTheme = readPreference(themeKey);
      const preferredDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      const initialTheme =
        storedTheme === "dark" || storedTheme === "light"
          ? storedTheme
          : preferredDark
            ? "dark"
            : "light";
      applyTheme(initialTheme);

      const storedView = readPreference(viewKey);
      const initialView = storedView === "simple" || storedView === "detailed" ? storedView : "simple";
      applyView(initialView);
      const revealSection = (target) => {
        if (!target) return;
        if (target.closest('[data-view-section="detailed"]')) applyView("detailed");
        target.tabIndex = -1;
        target.focus({preventScroll: true});
        target.scrollIntoView();
      };
      const revealHash = () => revealSection(document.getElementById(location.hash.slice(1)));
      revealHash();
      window.addEventListener("hashchange", revealHash);
      document.querySelectorAll(".checks a").forEach(link =>
        link.addEventListener("click", () => revealSection(document.getElementById(link.hash.slice(1))))
      );
      const bar = document.querySelector(".report-bar");
      const sidebar = document.getElementById("report-sections");
      const navButton = document.getElementById("mobile-sections");
      const setNavigation = (open) => {
        sidebar.toggleAttribute("data-open", open);
        navButton.setAttribute("aria-expanded", String(open));
      };
      navButton.addEventListener("click", () => setNavigation(!sidebar.hasAttribute("data-open")));
      sidebar.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => {
          setNavigation(false);
          const section = document.getElementById(link.hash.slice(1));
          if (section) { section.tabIndex = -1; section.focus({preventScroll: true}); }
        });
      });
      const trackHeader = () => bar.toggleAttribute("data-scrolled", window.scrollY > 12);
      trackHeader();
      window.addEventListener("scroll", trackHeader, {passive: true});
      document.addEventListener("click", event => {
        if (!sidebar.contains(event.target) && !navButton.contains(event.target)) setNavigation(false);
        const menu = bar.querySelector(".menu[open]");
        if (menu && !menu.contains(event.target)) menu.open = false;
      });
      const sectionLinks = new Map(Array.from(sidebar.querySelectorAll("a"), link => [link.hash.slice(1), link]));
      const updateSection = () => {
        const visible = Array.from(sectionLinks.keys(), id => document.getElementById(id))
          .filter(section => section?.getClientRects().length && section.getBoundingClientRect().top <= 140);
        const current = visible[visible.length - 1]?.id ?? "overview";
        sectionLinks.forEach((link, id) => {
          if (id === current) link.setAttribute("aria-current", "location");
          else link.removeAttribute("aria-current");
        });
      };
      const sectionObserver = new IntersectionObserver(updateSection, { rootMargin: "-65px 0px -60% 0px" });
      sectionLinks.forEach((link, id) => sectionObserver.observe(document.getElementById(id)));
      updateSection();

      themeButton.addEventListener("click", () => {
        const isDark = root.getAttribute("data-theme") === "dark";
        const next = isDark ? "light" : "dark";
        applyTheme(next);
        savePreference(themeKey, next);
      });

      viewButtons.forEach((button) => {
        button.addEventListener("click", () => {
          const mode = button.getAttribute("data-view-mode");
          if (!mode) return;
          applyView(mode);
          updateSection();
          savePreference(viewKey, mode);
          if (sidebar.hasAttribute("data-open")) {
            setNavigation(false);
            navButton.focus();
          }
        });
      });

      /* ---- Gauge detail panels ---- */
      const setGaugePanel = (key) => {
        let activeFound = false;
        gaugePanels.forEach((panel) => {
          if (!(panel instanceof HTMLElement)) return;
          const isTarget = panel.id === "gauge-detail-" + key;
          panel.hidden = !isTarget;
          if (isTarget) {
            activeFound = true;
            panel.scrollIntoView({ block: "nearest", behavior: "auto" });
          }
        });

        gaugeButtons.forEach((button) => {
          const isTarget = button.getAttribute("data-gauge-key") === key && activeFound;
          button.setAttribute("aria-expanded", isTarget ? "true" : "false");
        });
      };

      gaugeButtons.forEach((button) => {
        button.addEventListener("click", () => {
          const key = button.getAttribute("data-gauge-key");
          if (!key) return;
          const isExpanded = button.getAttribute("aria-expanded") === "true";
          if (isExpanded) {
            gaugePanels.forEach((panel) => {
              if (panel instanceof HTMLElement) {
                panel.hidden = true;
              }
            });
            button.setAttribute("aria-expanded", "false");
            return;
          }
          setGaugePanel(key);
        });
      });

      /* ---- Image lightbox ---- */
      const closeLightbox = () => {
        if (!lightbox || !lightboxImage || !lightboxCaption || lightbox.hidden) return;
        lightbox.setAttribute("hidden", "true");
        lightbox.setAttribute("aria-hidden", "true");
        lightboxImage.removeAttribute("src");
        lightboxImage.setAttribute("alt", "");
        lightboxCaption.textContent = "";
        if (lastFocused && typeof lastFocused.focus === "function") {
          lastFocused.focus();
        }
      };

      const openLightbox = (src, alt) => {
        if (!lightbox || !lightboxImage || !lightboxCaption) return;
        let previewUrl;
        try {
          previewUrl = new URL(src, document.baseURI);
        } catch (_) {
          return;
        }
        if (!["http:", "https:", "file:"].includes(previewUrl.protocol)) return;
        lastFocused = document.activeElement;
        lightboxImage.setAttribute("src", previewUrl.href);
        lightboxImage.setAttribute("alt", alt || "Screenshot preview");
        lightboxCaption.textContent = alt || previewUrl.href;
        lightbox.removeAttribute("hidden");
        lightbox.setAttribute("aria-hidden", "false");
        if (lightboxClose && typeof lightboxClose.focus === "function") {
          lightboxClose.focus();
        }
      };

      zoomTriggers.forEach((trigger) => {
        trigger.addEventListener("click", () => {
          const src = trigger.getAttribute("data-preview-src");
          if (!src) return;
          const alt = trigger.getAttribute("data-preview-alt") || "";
          openLightbox(src, alt);
        });
      });

      if (lightbox) {
        lightbox.addEventListener("click", (event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (target.matches("[data-lightbox-close]")) {
            closeLightbox();
          }
        });
      }
      if (lightboxClose) {
        lightboxClose.addEventListener("click", closeLightbox);
      }

      /* ---- Human-readable timestamps ---- */
      document.querySelectorAll("time[data-iso]").forEach((el) => {
        try {
          const d = new Date(el.getAttribute("data-iso"));
          if (isNaN(d.getTime())) return;
          el.textContent = d.toLocaleDateString("en-US", {
            year: "numeric", month: "short", day: "numeric"
          }) + " at " + d.toLocaleTimeString("en-US", {
            hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short"
          });
        } catch (_) { /* keep raw ISO fallback */ }
      });

      /* ---- Copy summary ---- */
      if (copyButton) {
        copyButton.addEventListener("click", () => {
          const scores = Array.from(document.querySelectorAll(".score-button"), (button) =>
            button.querySelector(".score-label").textContent + ": " + button.closest("tr").querySelector(".grade").textContent
          );
          const text = [document.querySelector(".verdict").textContent,
            document.querySelector(".target").textContent, ...scores].join("\\n");
          if (!navigator.clipboard?.writeText) {
            copyButton.textContent = "Copy unavailable";
            setTimeout(() => { copyButton.textContent = "Copy summary"; }, 2000);
          } else {
            navigator.clipboard.writeText(text).then(() => {
              copyButton.textContent = "Copied!";
              setTimeout(() => { copyButton.textContent = "Copy summary"; }, 2000);
            }).catch(() => {
              copyButton.textContent = "Copy unavailable";
              setTimeout(() => { copyButton.textContent = "Copy summary"; }, 2000);
            });
          }
        });
      }

      /* ---- Keyboard shortcuts ---- */
      const closeShortcuts = () => {
        if (!shortcutsOverlay || shortcutsOverlay.hidden) return;
        shortcutsOverlay.setAttribute("hidden", "true");
        shortcutsOverlay.setAttribute("aria-hidden", "true");
        if (shortcutsButton) shortcutsButton.setAttribute("aria-expanded", "false");
        if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
      };

      const openShortcuts = () => {
        if (!shortcutsOverlay) return;
        lastFocused = document.activeElement;
        shortcutsOverlay.removeAttribute("hidden");
        shortcutsOverlay.setAttribute("aria-hidden", "false");
        if (shortcutsButton) shortcutsButton.setAttribute("aria-expanded", "true");
        const closeBtn = shortcutsOverlay.querySelector(".lightbox-close");
        if (closeBtn) closeBtn.focus();
      };

      if (shortcutsButton) {
        shortcutsButton.addEventListener("click", () => {
          if (!shortcutsOverlay) return;
          if (shortcutsOverlay.hasAttribute("hidden")) openShortcuts();
          else closeShortcuts();
        });
      }

      if (shortcutsOverlay) {
        shortcutsOverlay.addEventListener("click", (event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (target.matches("[data-shortcuts-close]") || target.matches(".lightbox-close")) {
            closeShortcuts();
          }
        });
      }

      const closeAllOverlays = () => {
        closeLightbox();
        closeShortcuts();
      };

      window.addEventListener("keydown", (event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const openDialog = document.querySelector('.lightbox:not([hidden])');
        if (openDialog && event.key === "Tab") {
          event.preventDefault();
          openDialog.querySelector("button").focus();
          return;
        }
        if (openDialog && event.key !== "Escape" && event.key !== "?") return;
        if (openDialog === lightbox && event.key === "?") return;
        switch (event.key) {
          case "Escape":
            if (openDialog) closeAllOverlays();
            else if (sidebar.hasAttribute("data-open")) { setNavigation(false); navButton.focus(); }
            else {
              const menu = document.querySelector(".menu[open]");
              if (menu) { menu.open = false; menu.querySelector("summary").focus(); }
            }
            break;
          case "?":
            if (!shortcutsOverlay) break;
            if (shortcutsOverlay.hasAttribute("hidden")) openShortcuts();
            else closeShortcuts();
            break;
          case "t":
            themeButton.click();
            break;
          case "s": {
            const btn = viewButtons.find((b) => b.getAttribute("data-view-mode") === "simple");
            if (btn) btn.click();
            break;
          }
          case "d": {
            const btn = viewButtons.find((b) => b.getAttribute("data-view-mode") === "detailed");
            if (btn) btn.click();
            break;
          }
          case "c":
            if (copyButton) copyButton.click();
            break;
        }
      });
    })();
  </script>
</body>
</html>`;
}
