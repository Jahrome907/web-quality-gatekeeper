import { launch } from "chrome-launcher";
import path from "node:path";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Config } from "../config/schema.js";
import { writeJson } from "../utils/fs.js";
import type { Logger } from "../utils/logger.js";
import { retry } from "../utils/retry.js";
import type { AuditAuth } from "../utils/auth.js";
import { applyScopedAuthHeaders, toCookieHeader } from "../utils/auth.js";
import {
  isBrowserExecutableFile,
  resolveBrowserExecutablePath
} from "../utils/browserExecutable.js";
import {
  loadLighthousePuppeteer,
  type PuppeteerBrowserLike,
  type PuppeteerPageLike
} from "./lighthousePuppeteer.js";
import {
  NavigationTargetVerifier,
  UnresolvedTargetError,
  isAuditableHttpUrl,
  normalizeUrlHostname,
  resolveAuditedTarget,
  UsageError,
  type TargetResolutionPolicy,
  type VerifiedAuditTarget
} from "../utils/url.js";
import {
  addVerifiedResolverHost,
  assertResolverRelaunchAvailable,
  buildHostResolverRuleArgument,
  combineHostResolverRules,
  coordinateResolverHostVerification,
  createResolverLaunchSnapshot,
  ResolverPinningBudgetError
} from "./resolverPinning.js";

const requireSync = createRequire(import.meta.url);

const MAX_OPPORTUNITIES = 10;
const LOCAL_DATA_ENV_KEY = "LOCAL" + "APP" + "DATA";

export function loadLighthouse() {
  return import("lighthouse");
}

class ResolverPinningRequiredError extends Error {
  constructor(readonly hostname: string) {
    super(`Lighthouse resolver pinning required for ${hostname}`);
    this.name = "ResolverPinningRequiredError";
  }
}

export interface LighthouseBudgets {
  performance: number;
  lcpMs: number;
  cls: number;
  tbtMs: number;
}

export interface LighthouseMetrics {
  performanceScore: number;
  lcpMs: number;
  cls: number;
  tbtMs: number;
}

export interface LighthouseExtendedMetrics {
  fcpMs: number;
  speedIndexMs: number;
  ttiMs: number;
  ttfbMs: number;
}

export interface LighthouseCategoryScores {
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
}

export interface LighthouseOpportunity {
  id: string;
  title: string;
  score: number;
  displayValue: string;
  estimatedSavingsMs: number | null;
  estimatedSavingsBytes: number | null;
}

export interface LighthouseBudgetResults {
  performance: boolean;
  lcp: boolean;
  cls: boolean;
  tbt: boolean;
}

export interface LighthouseSummary {
  metrics: LighthouseMetrics;
  budgets: LighthouseBudgets;
  budgetResults: LighthouseBudgetResults;
  reportPath: string;
  categoryScores?: LighthouseCategoryScores;
  extendedMetrics?: LighthouseExtendedMetrics;
  opportunities?: LighthouseOpportunity[];
}

interface LighthouseAuditLike {
  id: string;
  title?: string;
  score?: number | null;
  numericValue?: number;
  displayValue?: string;
  details?: {
    overallSavingsMs?: number;
    overallSavingsBytes?: number;
  };
}

interface LighthouseLhrLike {
  categories?: Record<string, { score?: number | null }>;
  audits: Record<string, LighthouseAuditLike | undefined>;
  finalDisplayedUrl?: string;
  finalUrl?: string;
  runtimeError?: {
    code?: string;
    message?: string;
  } | null;
}

export interface LighthouseRunOptions {
  hostResolverRules?: string | null;
  targetPolicy?: TargetResolutionPolicy;
}

interface LighthouseAttemptResult {
  summary: LighthouseSummary;
  finalNavigationUrl: string;
  finalTarget: VerifiedAuditTarget | null;
}

export function evaluateBudgets(
  metrics: LighthouseMetrics,
  budgets: LighthouseBudgets
): LighthouseBudgetResults {
  return {
    performance: metrics.performanceScore >= budgets.performance,
    lcp: metrics.lcpMs <= budgets.lcpMs,
    cls: metrics.cls <= budgets.cls,
    tbt: metrics.tbtMs <= budgets.tbtMs
  };
}

export function toFixedScore(score: number | null | undefined): number {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return 0;
  }
  return Number(score.toFixed(2));
}

function toNumericValue(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function toNullableNumeric(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toError(error: unknown, fallbackMessage: string): Error {
  return error instanceof Error ? error : new Error(fallbackMessage);
}

function toLighthouseRuntimeError(
  runtimeError: NonNullable<LighthouseLhrLike["runtimeError"]>
): Error {
  const code = runtimeError.code ?? "unknown";
  const message = runtimeError.message ?? "Lighthouse reported a runtime error";
  return new Error(`Lighthouse runtime error ${code}: ${message}`);
}

function categoryScore(lhr: LighthouseLhrLike, key: string): number {
  return toFixedScore(lhr.categories?.[key]?.score ?? 0);
}

function requiredPerformanceScore(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(
      "Lighthouse required performance score must be a finite number between 0 and 1."
    );
  }
  return toFixedScore(value);
}

function requiredNonNegativeMetric(label: string, value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Lighthouse required ${label} must be a finite non-negative number.`);
  }
  return value;
}

function extractExtendedMetrics(lhr: LighthouseLhrLike): LighthouseExtendedMetrics {
  const fcp = lhr.audits["first-contentful-paint"];
  const speedIndex = lhr.audits["speed-index"];
  const tti = lhr.audits["interactive"];
  const ttfb = lhr.audits["server-response-time"];

  return {
    fcpMs: toNumericValue(fcp?.numericValue),
    speedIndexMs: toNumericValue(speedIndex?.numericValue),
    ttiMs: toNumericValue(tti?.numericValue),
    ttfbMs: toNumericValue(ttfb?.numericValue)
  };
}

function extractOpportunities(lhr: LighthouseLhrLike): LighthouseOpportunity[] {
  const ranked = Object.values(lhr.audits)
    .filter((audit): audit is LighthouseAuditLike => Boolean(audit))
    .map((audit) => ({
      sourceScore: audit.score,
      opportunity: {
        id: audit.id,
        title: audit.title ?? audit.id,
        score: toFixedScore(audit.score),
        displayValue: audit.displayValue ?? "",
        estimatedSavingsMs: toNullableNumeric(audit.details?.overallSavingsMs),
        estimatedSavingsBytes: toNullableNumeric(audit.details?.overallSavingsBytes)
      }
    }))
    .filter(({ sourceScore }) => {
      return (
        typeof sourceScore === "number" &&
        Number.isFinite(sourceScore) &&
        sourceScore >= 0 &&
        sourceScore < 1
      );
    })
    .filter(({ opportunity }) => {
      return (
        (opportunity.estimatedSavingsMs !== null && opportunity.estimatedSavingsMs > 0) ||
        (opportunity.estimatedSavingsBytes !== null && opportunity.estimatedSavingsBytes > 0)
      );
    })
    .sort((left, right) => {
      const timeDelta =
        (right.opportunity.estimatedSavingsMs ?? 0) - (left.opportunity.estimatedSavingsMs ?? 0);
      if (timeDelta !== 0) {
        return timeDelta;
      }

      const bytesDelta =
        (right.opportunity.estimatedSavingsBytes ?? 0) -
        (left.opportunity.estimatedSavingsBytes ?? 0);
      if (bytesDelta !== 0) {
        return bytesDelta;
      }

      const idDelta = left.opportunity.id.localeCompare(right.opportunity.id);
      if (idDelta !== 0) {
        return idDelta;
      }

      return left.opportunity.title.localeCompare(right.opportunity.title);
    });

  return ranked.slice(0, MAX_OPPORTUNITIES).map(({ opportunity }) => opportunity);
}

function getChromeFlags(): string[] {
  const flags = ["--headless", "--disable-gpu"];

  const isCI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
  if (isCI) {
    flags.push("--no-sandbox", "--disable-setuid-sandbox");
  }

  return flags;
}

interface PortableLighthouseRuntime {
  restore: () => Promise<void>;
  envVars?: Record<string, string | undefined>;
  userDataDir?: string;
}

async function closePuppeteerPage(page: PuppeteerPageLike | null, logger: Logger): Promise<void> {
  if (!page) {
    return;
  }

  try {
    await page.close();
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    logger.debug(`Failed to close Lighthouse page: ${message}`);
  }
}

async function disconnectPuppeteerBrowser(
  browser: PuppeteerBrowserLike | null,
  logger: Logger
): Promise<void> {
  if (!browser) {
    return;
  }

  try {
    await browser.disconnect();
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    logger.debug(`Failed to disconnect Lighthouse browser: ${message}`);
  }
}

async function createPortableLighthouseRuntime(
  outDir: string,
  logger: Logger
): Promise<PortableLighthouseRuntime> {
  if (process.platform === "win32") {
    return { restore: async () => {} };
  }

  await mkdir(outDir, { recursive: true });
  let runtimeRoot: string | null = null;
  try {
    runtimeRoot = await mkdtemp(path.join(outDir, ".lighthouse-runtime-"));
    const portableLocalDataRoot = path.join(runtimeRoot, "localdata");
    const portableTemp = path.join(runtimeRoot, "temp");
    const portableProfile = path.join(runtimeRoot, "profile");
    await mkdir(portableLocalDataRoot, { recursive: true });
    await mkdir(portableTemp, { recursive: true });
    await mkdir(portableProfile, { recursive: true });
    const createdRuntimeRoot = runtimeRoot;

    logger.debug(`Using portable Lighthouse runtime root at ${runtimeRoot}`);

    return {
      envVars: {
        ...process.env,
        [LOCAL_DATA_ENV_KEY]: portableLocalDataRoot,
        TEMP: portableTemp,
        TMP: portableTemp
      },
      userDataDir: portableProfile,
      restore: async () => {
        await rm(createdRuntimeRoot, { recursive: true, force: true });
      }
    };
  } catch (error) {
    if (runtimeRoot) {
      try {
        await rm(runtimeRoot, { recursive: true, force: true });
      } catch (cleanupError) {
        logger.debug(
          `Ignoring Lighthouse runtime setup cleanup failure: ${
            cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
          }`
        );
      }
    }
    throw error;
  }
}

/**
 * Resolve a Chrome/Chromium executable path for Lighthouse.
 *
 * Priority:
 *  1. $CHROME_PATH environment variable (user override)
 *  2. Playwright's bundled Chromium (detected via playwright module)
 *  3. undefined — let chrome-launcher search system defaults
 */
function resolveChromePath(): string | undefined {
  const systemChromePath = resolveBrowserExecutablePath(process.env.CHROME_PATH);
  if (systemChromePath) {
    return systemChromePath;
  }

  // Try Playwright's bundled Chromium
  try {
    const pw = requireSync("playwright") as { chromium: { executablePath: () => string } };
    const execPath = pw.chromium.executablePath();
    if (execPath && isBrowserExecutableFile(execPath)) {
      return execPath;
    }
  } catch {
    // Playwright not installed - fall through
  }

  return undefined;
}

async function killChromeQuietly(
  chrome: { kill: () => void | Promise<void> } | null,
  logger: Logger
): Promise<void> {
  if (!chrome) {
    return;
  }
  try {
    await chrome.kill();
  } catch (error) {
    logger.debug(
      `Ignoring Lighthouse Chrome cleanup failure: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

async function restoreRuntimeQuietly(
  runtime: { restore: () => Promise<void> },
  logger: Logger
): Promise<void> {
  try {
    await runtime.restore();
  } catch (error) {
    logger.debug(
      `Ignoring Lighthouse runtime cleanup failure: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
function buildLighthouseHeaders(auth: AuditAuth | null): Record<string, string> | null {
  if (!auth) {
    return null;
  }

  const headers: Record<string, string> = { ...auth.headers };
  const hasCookieHeader = Object.keys(headers).some((key) => key.toLowerCase() === "cookie");
  if (!hasCookieHeader) {
    const cookieHeader = toCookieHeader(auth.cookies);
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
  }

  return Object.keys(headers).length > 0 ? headers : null;
}

export async function runLighthouseAudit(
  url: string,
  outDir: string,
  config: Config,
  logger: Logger,
  auth: AuditAuth | null = null,
  options: LighthouseRunOptions = {}
): Promise<LighthouseSummary> {
  const { default: lighthouse, desktopConfig } = await loadLighthouse();
  logger.debug("Running Lighthouse audit");
  const runtime = await createPortableLighthouseRuntime(outDir, logger);
  try {
    const initialTarget = options.targetPolicy
      ? await resolveAuditedTarget(url, logger, options.targetPolicy, {
          context: "Lighthouse target"
        })
      : null;
    const authHeaders = buildLighthouseHeaders(auth);
    const authTargetUrl = initialTarget?.url ?? url;
    const chromePath = resolveChromePath();
    if (chromePath) {
      logger.debug(`Using Chrome at: ${chromePath}`);
    }

    async function runAttempt(
      auditUrl: string,
      launchHostResolverRules: string | null,
      launchPinnedHostResolverRules: Map<string, string | null>
    ): Promise<LighthouseAttemptResult> {
      const resolverSnapshot = createResolverLaunchSnapshot(
        launchPinnedHostResolverRules,
        launchHostResolverRules
      );
      const chromeFlags = getChromeFlags();
      const resolverRuleArgument = buildHostResolverRuleArgument(
        resolverSnapshot.hostResolverRules,
        "Lighthouse",
        normalizeUrlHostname(auditUrl)
      );
      if (resolverRuleArgument) {
        chromeFlags.push(resolverRuleArgument);
      }
      const chrome = await launch({
        chromeFlags,
        ...(runtime.envVars ? { envVars: runtime.envVars } : {}),
        ...(runtime.userDataDir ? { userDataDir: runtime.userDataDir } : {}),
        ...(chromePath ? { chromePath } : {})
      });
      let puppeteerBrowser: PuppeteerBrowserLike | null = null;
      let puppeteerPage: PuppeteerPageLike | null = null;
      let blockedRequestError: Error | null = null;
      try {
        const activePinnedHosts = resolverSnapshot.pinnedHosts;
        const pendingResolverVerifications = new Map<string, Promise<VerifiedAuditTarget | null>>();
        const navigationTargetVerifier = new NavigationTargetVerifier(
          logger,
          options.targetPolicy,
          {
            initialTrustedHosts: activePinnedHosts,
            trustResolvedHosts: false
          }
        );

        if (options.targetPolicy || authHeaders) {
          const puppeteer = await loadLighthousePuppeteer();
          puppeteerBrowser = await puppeteer.connect({
            browserURL: `http://127.0.0.1:${chrome.port}`,
            defaultViewport: null
          });
          puppeteerPage = await puppeteerBrowser.newPage();
          await puppeteerPage.setRequestInterception(true);
          puppeteerPage.on("request", async (request) => {
            const isNavigationRequest = request.isNavigationRequest();
            let hadPendingVerification = false;
            try {
              if (options.targetPolicy && isAuditableHttpUrl(request.url())) {
                options.targetPolicy.observeUrl?.(request.url());
                const hostname = normalizeUrlHostname(request.url());
                hadPendingVerification = pendingResolverVerifications.has(hostname);
                const contextLabel = isNavigationRequest
                  ? "Lighthouse navigation target"
                  : "Lighthouse request target";
                const verifiedTarget = await coordinateResolverHostVerification(
                  launchPinnedHostResolverRules,
                  pendingResolverVerifications,
                  hostname,
                  "Lighthouse",
                  () => navigationTargetVerifier.verify(request.url(), contextLabel),
                  { retainUnresolvedRejection: !isNavigationRequest }
                );
                if (!activePinnedHosts.has(hostname)) {
                  if (verifiedTarget?.hostResolverRules) {
                    throw new ResolverPinningRequiredError(hostname);
                  }
                  activePinnedHosts.set(hostname, null);
                }
              }

              const scopedHeaders = applyScopedAuthHeaders({
                requestUrl: request.url(),
                targetUrl: authTargetUrl,
                requestHeaders: request.headers(),
                authHeaders
              });
              await request.continue({ headers: scopedHeaders });
            } catch (error) {
              const nextError = toError(error, "Blocked Lighthouse request");
              if (nextError instanceof UnresolvedTargetError && !isNavigationRequest) {
                if (!hadPendingVerification) {
                  logger.warn(
                    `Blocked unresolved non-navigation Lighthouse request: ${nextError.hostname}. ` +
                      "DNS resolution failed during SSRF safety checks."
                  );
                }
                await request.abort("blockedbyclient");
                return;
              }
              if (
                !blockedRequestError ||
                (nextError instanceof ResolverPinningBudgetError &&
                  blockedRequestError instanceof ResolverPinningRequiredError)
              ) {
                blockedRequestError = nextError;
              }
              await request.abort("blockedbyclient");
            }
          });
        }

        const retryCount = config.retries?.count ?? 1;
        const retryDelayMs = config.retries?.delayMs ?? 2000;
        const isMobile = config.lighthouse.formFactor === "mobile";
        const screenEmulation = isMobile
          ? {
              mobile: true,
              width: 412,
              height: 823,
              deviceScaleFactor: 2
            }
          : {
              mobile: false,
              width: 1350,
              height: 940,
              deviceScaleFactor: 1
            };

        const runnerFlags = {
          port: chrome.port,
          output: "json" as const,
          logLevel: "error" as const,
          onlyCategories: ["performance", "accessibility", "best-practices", "seo"]
        };
        const lighthouseConfig = isMobile
          ? {
              extends: "lighthouse:default" as const,
              settings: {
                formFactor: config.lighthouse.formFactor,
                screenEmulation
              }
            }
          : desktopConfig;

        const runnerResult = await retry(
          async () => {
            try {
              const result = puppeteerPage
                ? await lighthouse(auditUrl, runnerFlags, lighthouseConfig, puppeteerPage as never)
                : await lighthouse(auditUrl, runnerFlags, lighthouseConfig);
              if (blockedRequestError) {
                throw blockedRequestError;
              }
              const lhr = result?.lhr as LighthouseLhrLike | undefined;
              if (lhr?.runtimeError) {
                throw toLighthouseRuntimeError(lhr.runtimeError);
              }
              return result;
            } catch (error) {
              throw blockedRequestError ?? toError(error, "Lighthouse run failed");
            }
          },
          {
            maxRetries: retryCount,
            baseDelayMs: retryDelayMs,
            logger,
            isRetryable: (error) =>
              !(error instanceof UsageError) && !(error instanceof ResolverPinningRequiredError)
          }
        );

        if (blockedRequestError) {
          throw blockedRequestError;
        }

        if (!runnerResult?.lhr) {
          throw new Error("Lighthouse did not return a result");
        }

        const lhr = runnerResult.lhr as LighthouseLhrLike;
        const finalNavigationUrl =
          typeof lhr.finalDisplayedUrl === "string"
            ? lhr.finalDisplayedUrl
            : typeof lhr.finalUrl === "string"
              ? lhr.finalUrl
              : auditUrl;
        options.targetPolicy?.observeUrl?.(finalNavigationUrl);
        let finalTarget: VerifiedAuditTarget | null = null;
        if (options.targetPolicy) {
          if (normalizeUrlHostname(finalNavigationUrl) !== normalizeUrlHostname(auditUrl)) {
            finalTarget = await navigationTargetVerifier.verify(
              finalNavigationUrl,
              "final Lighthouse target"
            );
          }
        }
        const lcpAudit = lhr.audits["largest-contentful-paint"];
        const clsAudit = lhr.audits["cumulative-layout-shift"];
        const tbtAudit = lhr.audits["total-blocking-time"];

        const metrics: LighthouseMetrics = {
          performanceScore: requiredPerformanceScore(lhr.categories?.performance?.score),
          lcpMs: requiredNonNegativeMetric("LCP", lcpAudit?.numericValue),
          cls: requiredNonNegativeMetric("CLS", clsAudit?.numericValue),
          tbtMs: requiredNonNegativeMetric("TBT", tbtAudit?.numericValue)
        };

        const budgets = config.lighthouse.budgets;
        const budgetResults = evaluateBudgets(metrics, budgets);

        const categoryScores: LighthouseCategoryScores = {
          performance: metrics.performanceScore,
          accessibility: categoryScore(lhr, "accessibility"),
          bestPractices: categoryScore(lhr, "best-practices"),
          seo: categoryScore(lhr, "seo")
        };

        const reportPath = path.join(outDir, "lighthouse.json");
        await writeJson(reportPath, runnerResult.lhr);

        return {
          summary: {
            metrics,
            budgets,
            budgetResults,
            reportPath,
            categoryScores,
            extendedMetrics: extractExtendedMetrics(lhr),
            opportunities: extractOpportunities(lhr)
          },
          finalNavigationUrl,
          finalTarget
        };
      } finally {
        await closePuppeteerPage(puppeteerPage, logger);
        await disconnectPuppeteerBrowser(puppeteerBrowser, logger);
        await killChromeQuietly(chrome, logger);
      }
    }

    let currentAuditUrl = url;
    let currentLaunchHostResolverRules =
      options.hostResolverRules ?? initialTarget?.hostResolverRules ?? null;
    const launchPinnedHostResolverRules = new Map<string, string | null>();

    if (initialTarget) {
      addVerifiedResolverHost(
        launchPinnedHostResolverRules,
        initialTarget.classification.hostname,
        currentLaunchHostResolverRules,
        "Lighthouse"
      );
    }

    for (let relaunchCount = 0; ; relaunchCount += 1) {
      let attempt: LighthouseAttemptResult;
      try {
        attempt = await runAttempt(
          currentAuditUrl,
          currentLaunchHostResolverRules,
          launchPinnedHostResolverRules
        );
      } catch (error) {
        if (!(error instanceof ResolverPinningRequiredError) || !options.targetPolicy) {
          throw error;
        }
        assertResolverRelaunchAvailable("Lighthouse", relaunchCount, error.hostname);
        currentLaunchHostResolverRules = combineHostResolverRules(launchPinnedHostResolverRules);
        logger.debug(`Relaunching Lighthouse Chrome with resolver pin for ${error.hostname}`);
        continue;
      }

      if (!options.targetPolicy || !attempt.finalTarget) {
        return attempt.summary;
      }

      const finalHostname = normalizeUrlHostname(attempt.finalTarget.url);
      if (launchPinnedHostResolverRules.has(finalHostname)) {
        return attempt.summary;
      }

      assertResolverRelaunchAvailable("Lighthouse", relaunchCount, finalHostname);

      logger.debug("Relaunching Lighthouse Chrome with landing host resolver rules");
      currentAuditUrl = attempt.finalTarget.url;
      addVerifiedResolverHost(
        launchPinnedHostResolverRules,
        finalHostname,
        attempt.finalTarget.hostResolverRules,
        "Lighthouse"
      );
      currentLaunchHostResolverRules = combineHostResolverRules(launchPinnedHostResolverRules);
    }
  } finally {
    await restoreRuntimeQuietly(runtime, logger);
  }
}
