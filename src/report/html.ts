import path from "node:path";
import { createReportViewModel, type HtmlReportSource } from "./viewModel.js";
import { renderReportTemplate } from "./templates/reportTemplate.js";

export type { AggregateHtmlReport, HtmlReportSource, ReportViewModel } from "./viewModel.js";

export interface HtmlReportOptions {
  reportPath?: string;
}

function isExternalOrFragmentPath(value: string): boolean {
  return value.startsWith("#") || value.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(value);
}

function createAssetPathRebaser(reportPath = "report.html") {
  const normalizedReportPath = reportPath.replaceAll("\\", "/");
  if (path.posix.isAbsolute(normalizedReportPath)) {
    throw new Error("HTML report path must be relative to the output bundle.");
  }
  const reportDirectory = path.posix.dirname(normalizedReportPath);

  return (assetPath: string): string => {
    if (isExternalOrFragmentPath(assetPath)) {
      return assetPath;
    }
    const normalized = assetPath.replaceAll("\\", "/");
    const relative =
      reportDirectory === "."
        ? normalized
        : path.posix.relative(reportDirectory, normalized) || path.posix.basename(normalized);
    // Directory names come from filesystem paths. Encode them once as URL segments
    // while preserving the generated filename and any existing URL suffix.
    const parts = relative.split("/");
    const file = parts.pop()!;
    return [...parts.map(encodeURIComponent), file].join("/");
  };
}

export function buildHtmlReport(
  summary: HtmlReportSource,
  options: HtmlReportOptions = {}
): string {
  return renderReportTemplate(
    createReportViewModel(summary),
    createAssetPathRebaser(options.reportPath)
  );
}
