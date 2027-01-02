import path from "node:path";
import type { Browser, BrowserContext, ConsoleMessage, Page, Request, Route } from "playwright";
import type { Config, ScreenshotDefinition } from "../config/schema.js";
import { ensureDir, validateResolvedPathWithinBase } from "../utils/fs.js";
import type { Logger } from "../utils/logger.js";
import { retry } from "../utils/retry.js";
import type { AuditAuth } from "../utils/auth.js";
import { applyScopedAuthHeaders } from "../utils/auth.js";
import { resolveBrowserExecutablePath } from "../utils/browserExecutable.js";
import {
  NavigationTargetVerifier,
  UnresolvedTargetError,
  isAuditableHttpUrl,
  normalizeUrlHostname,
  sanitizeUrlForDisplay,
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
  createResolverLaunchSnapshot
} from "./resolverPinning.js";

const MAX_CONSOLE_MESSAGES = 200;
const MAX_JS_ERRORS = 100;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_SEGMENT_CAPTURE_POINTS = 200;
export class ResolverPinningRequiredError extends Error {
  constructor(readonly hostname: string) {
    super(`Browser resolver pinning required for ${hostname}`);
    this.name = "ResolverPinningRequiredError";
  }
}

function resolveChromePath(): string | undefined {
  return resolveBrowserExecutablePath(process.env.CHROME_PATH);
}

export function loadPlaywright() {
  return import("playwright");
}

export interface ScreenshotResult {
  name: string;
  path: string;
  url: string;
  fullPage: boolean;
}

export interface ConsoleMessageSummaryItem {
  type: string;
  text: string;
  location: string | null;
}

export interface JsErrorSummaryItem {
  message: string;
  stack: string | null;
}

export interface ConsoleSummary {
  total: number;
  errorCount: number;
  warningCount: number;
  dropped: number;
  messages: ConsoleMessageSummaryItem[];
}

export interface JsErrorSummary {
  total: number;
  dropped: number;
  errors: JsErrorSummaryItem[];
}

export interface NetworkRequestSummary {
  totalRequests: number;
  failedRequests: number;
  transferSizeBytes: number;
  resourceTypeBreakdown: Record<string, number>;
}

export interface RuntimeSignalSummary {
  console: ConsoleSummary;
  jsErrors: JsErrorSummary;
  network: NetworkRequestSummary;
}

export interface RuntimeSignalCollector {
  snapshot: () => RuntimeSignalSummary;
}

export interface BrowserLaunchOptions {
  hostResolverRules?: string | null;
  targetPolicy?: TargetResolutionPolicy;
  resolverPinningState?: ResolverPinningState;
}

export interface ResolverPinningState {
  verifiedHosts: Map<string, string | null>;
  relaunchCount: number;
}

export function sanitizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-_]/g, "-");
}

export function validateScreenshotPath(shotPath: string): void {
  if (shotPath === "@target") {
    return;
  }
  if (shotPath.includes("://")) {
    throw new Error(`Screenshot path must be a relative path, not a URL: ${shotPath}`);
  }
  if (shotPath.startsWith("//") || shotPath.startsWith("/\\")) {
    throw new Error(`Screenshot path must not be protocol-relative: ${shotPath}`);
  }
  if (!shotPath.startsWith("/")) {
    throw new Error(`Screenshot path must be @target or start with /: ${shotPath}`);
  }
}

export function resolveUrl(baseUrl: string, shotPath: string): string {
  validateScreenshotPath(shotPath);
  if (shotPath === "@target") {
    return baseUrl;
  }
  return new URL(shotPath, baseUrl).toString();
}

function truncateText(value: string, maxLength: number = MAX_MESSAGE_LENGTH): string {
  const normalized = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

function sanitizeConsoleLocation(message: ConsoleMessage): string | null {
  const location = message.location();
  if (!location?.url) {
    return null;
  }
  const line = typeof location.lineNumber === "number" ? location.lineNumber : 0;
  const column = typeof location.columnNumber === "number" ? location.columnNumber : 0;
  return `${sanitizeUrlForDisplay(location.url)}:${line}:${column}`;
}

function toSortedBreakdown(source: Map<string, number>): Record<string, number> {
  const entries = Array.from(source.entries()).sort((left, right) =>
    left[0].localeCompare(right[0])
  );
  return Object.fromEntries(entries);
}

function createRuntimeSignalCollector(page: Page): RuntimeSignalCollector {
  const maybePage = page as unknown as {
    on?: (event: string, handler: (...args: unknown[]) => void) => void;
  };
  if (typeof maybePage.on !== "function") {
    return {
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
    };
  }

  let consoleTotal = 0;
  let consoleErrorCount = 0;
  let consoleWarningCount = 0;
  let consoleDropped = 0;
  const consoleMessages: ConsoleMessageSummaryItem[] = [];

  let jsErrorTotal = 0;
  let jsErrorDropped = 0;
  const jsErrors: JsErrorSummaryItem[] = [];

  let requestTotal = 0;
  let requestFailed = 0;
  let transferSizeBytes = 0;
  const resourceTypeBreakdown = new Map<string, number>();

  maybePage.on("console", (message) => {
    const consoleMessage = message as ConsoleMessage;
    consoleTotal += 1;
    const messageType = consoleMessage.type();
    if (messageType === "error") {
      consoleErrorCount += 1;
    } else if (messageType === "warning") {
      consoleWarningCount += 1;
    }

    if (consoleMessages.length >= MAX_CONSOLE_MESSAGES) {
      consoleDropped += 1;
      return;
    }

    consoleMessages.push({
      type: messageType,
      text: truncateText(consoleMessage.text()),
      location: sanitizeConsoleLocation(consoleMessage)
    });
  });

  maybePage.on("pageerror", (error) => {
    const pageError = error as Error;
    jsErrorTotal += 1;
    if (jsErrors.length >= MAX_JS_ERRORS) {
      jsErrorDropped += 1;
      return;
    }

    jsErrors.push({
      message: truncateText(pageError.message),
      stack: pageError.stack ? truncateText(pageError.stack, MAX_MESSAGE_LENGTH * 2) : null
    });
  });

  maybePage.on("request", (request) => {
    const networkRequest = request as { resourceType: () => string };
    requestTotal += 1;
    const type = networkRequest.resourceType();
    const previous = resourceTypeBreakdown.get(type) ?? 0;
    resourceTypeBreakdown.set(type, previous + 1);
  });

  maybePage.on("requestfailed", () => {
    requestFailed += 1;
  });

  maybePage.on("response", (response) => {
    const networkResponse = response as { headers: () => Record<string, string> };
    const contentLength = networkResponse.headers()["content-length"];
    if (!contentLength) {
      return;
    }
    const parsed = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      transferSizeBytes += parsed;
    }
  });

  return {
    snapshot: () => ({
      console: {
        total: consoleTotal,
        errorCount: consoleErrorCount,
        warningCount: consoleWarningCount,
        dropped: consoleDropped,
        messages: consoleMessages.slice()
      },
      jsErrors: {
        total: jsErrorTotal,
        dropped: jsErrorDropped,
        errors: jsErrors.slice()
      },
      network: {
        totalRequests: requestTotal,
        failedRequests: requestFailed,
        transferSizeBytes,
        resourceTypeBreakdown: toSortedBreakdown(resourceTypeBreakdown)
      }
    })
  };
}

async function applyStabilityOverrides(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `*{animation:none !important;transition:none !important;scroll-behavior:auto !important;}`
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function closeQuietly(
  resource: { close: () => Promise<void> } | null,
  logger: Logger,
  label: string
): Promise<void> {
  if (!resource) {
    return;
  }

  try {
    await resource.close();
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    logger.debug(`Failed to close Playwright ${label}: ${message}`);
  }
}

interface OpenPageNavigationResult {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  runtimeSignals: RuntimeSignalCollector;
  resolvedTarget: { url: string; hostResolverRules: string | null } | null;
}

interface BlockedRequestState {
  error: Error | null;
  documentError: Error | null;
}

const blockedRequestStates = new WeakMap<Page, BlockedRequestState>();
const pageUrlObservers = new WeakMap<Page, (url: string) => void>();

function toError(error: unknown, fallbackMessage: string): Error {
  return error instanceof Error ? error : new Error(fallbackMessage);
}

function recordBlockedRequest(state: BlockedRequestState, error: unknown): void {
  const nextError = toError(error, "Blocked outbound request");
  if (
    !state.error ||
    (state.error instanceof ResolverPinningRequiredError &&
      !(nextError instanceof ResolverPinningRequiredError))
  ) {
    state.error = nextError;
  }
}

function takeBlockedRequestError(state: BlockedRequestState | null | undefined): Error | null {
  if (!state) {
    return null;
  }

  // Preserve the original policy or resolver error when blocking also aborts a navigation.
  const blockedError = state.error ?? state.documentError;
  state.error = null;
  state.documentError = null;
  return blockedError;
}

function navigationFailure(reason: string, url: string): Error {
  return new Error(`Browser navigation failed with ${reason} for ${sanitizeUrlForDisplay(url)}`);
}

function isMainNavigation(page: Page, request: Request): boolean {
  if (!request.isNavigationRequest()) return false;
  try {
    return request.frame() === page.mainFrame();
  } catch {
    // Playwright can announce a navigation before its child frame exists.
    return false;
  }
}

// A document can replace itself after goto() resolves, including while waiting for a
// selector or taking a screenshot. Surface those failures at the same audit checkpoints.
function watchDocumentFailures(page: Page, state: BlockedRequestState): void {
  page.on("response", (response) => {
    const status = response.status();
    if (status >= 400 && isMainNavigation(page, response.request())) {
      state.documentError ??= navigationFailure(`HTTP ${status}`, response.url());
    }
  });
  page.on("requestfailed", (request) => {
    if (!isMainNavigation(page, request)) return;
    const reason = request.failure()?.errorText;
    // Chromium cancels a pending navigation when another one supersedes it.
    if (reason === "net::ERR_ABORTED") return;
    state.documentError ??= navigationFailure(reason || "a network error", request.url());
  });
}

function assertSuccessfulNavigationResponse(
  response: Awaited<ReturnType<Page["goto"]>>,
  requestedUrl: string
): void {
  // Playwright returns null for same-document navigations and non-HTTP URLs. Those
  // do not provide an HTTP status to evaluate. HTTP document navigations return
  // the final response after redirects, which is the response that determines
  // whether the audited page was actually reachable.
  if (!response) {
    return;
  }

  const status = response.status();
  if (status >= 400) {
    throw navigationFailure(`HTTP ${status}`, response.url() || requestedUrl);
  }
}

async function runWithBlockedRequestHandling<T>(page: Page, action: () => Promise<T>): Promise<T> {
  const state = blockedRequestStates.get(page);
  if (!state) {
    return action();
  }

  try {
    const result = await action();
    const blockedError = takeBlockedRequestError(state);
    if (blockedError) {
      throw blockedError;
    }
    return result;
  } catch (error) {
    throw takeBlockedRequestError(state) ?? toError(error, "Browser request failed");
  }
}

// A timed-out attempt can still receive its error response while the next attempt waits.
// That response belongs to the abandoned navigation.
function discardAbandonedNavigationFailure(page: Page): void {
  const state = blockedRequestStates.get(page);
  if (state) state.documentError = null;
}

export function assertNoBlockedBrowserRequest(page: Page): void {
  const blockedError = takeBlockedRequestError(blockedRequestStates.get(page));
  if (blockedError) {
    throw blockedError;
  }
}

async function launchNavigatedPage(
  navigationUrl: string,
  authScopeUrl: string,
  launchHostResolverRules: string | null,
  config: Config,
  logger: Logger,
  auth: AuditAuth | null,
  options: BrowserLaunchOptions,
  initialTrustedHosts: Map<string, string | null>
): Promise<OpenPageNavigationResult> {
  const { chromium } = await loadPlaywright();
  logger.debug("Launching Playwright browser");
  const resolverSnapshot = createResolverLaunchSnapshot(
    initialTrustedHosts,
    launchHostResolverRules
  );
  const resolverRuleArgument = buildHostResolverRuleArgument(
    resolverSnapshot.hostResolverRules,
    "Playwright",
    normalizeUrlHostname(navigationUrl)
  );
  const launchArgs = resolverRuleArgument ? [resolverRuleArgument] : undefined;
  const chromePath = resolveChromePath();
  if (chromePath) {
    logger.debug(`Using Chrome at: ${chromePath}`);
  }
  const browser = await chromium.launch({
    headless: true,
    ...(chromePath ? { executablePath: chromePath } : {}),
    ...(launchArgs ? { args: launchArgs } : {})
  });
  const extraHeaders = auth?.headers && Object.keys(auth.headers).length > 0 ? auth.headers : null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  const blockedRequestState: BlockedRequestState = { error: null, documentError: null };
  const activePinnedHosts = resolverSnapshot.pinnedHosts;
  const pendingResolverVerifications = new Map<string, Promise<VerifiedAuditTarget | null>>();
  const navigationTargetVerifier = new NavigationTargetVerifier(logger, options.targetPolicy, {
    initialTrustedHosts: activePinnedHosts,
    trustResolvedHosts: false
  });

  try {
    context = await browser.newContext({
      viewport: config.playwright.viewport,
      userAgent: config.playwright.userAgent,
      locale: config.playwright.locale,
      colorScheme: config.playwright.colorScheme
    });

    if (auth?.cookies.length) {
      await context.addCookies(
        auth.cookies.map((cookie) => ({
          name: cookie.name,
          value: cookie.value,
          url: authScopeUrl
        }))
      );
    }

    if (options.targetPolicy || extraHeaders) {
      await context.route("**", async (route: Route) => {
        const request = route.request() as Request;

        if (options.targetPolicy && isAuditableHttpUrl(request.url())) {
          options.targetPolicy.observeUrl?.(request.url());
          const hostname = normalizeUrlHostname(request.url());
          const isNavigationRequest = request.isNavigationRequest();
          const hadPendingVerification = pendingResolverVerifications.has(hostname);
          try {
            const contextLabel = isNavigationRequest ? "navigation target" : "request target";
            const verifiedTarget = await coordinateResolverHostVerification(
              initialTrustedHosts,
              pendingResolverVerifications,
              hostname,
              "Playwright",
              () => navigationTargetVerifier.verify(request.url(), contextLabel),
              { retainUnresolvedRejection: !isNavigationRequest }
            );
            if (!activePinnedHosts.has(hostname)) {
              if (verifiedTarget?.hostResolverRules) {
                throw new ResolverPinningRequiredError(hostname);
              }
              activePinnedHosts.set(hostname, null);
            }
          } catch (error) {
            if (error instanceof UnresolvedTargetError && !isNavigationRequest) {
              if (!hadPendingVerification) {
                logger.warn(
                  `Blocked unresolved non-navigation Playwright request: ${error.hostname}. ` +
                    "DNS resolution failed during SSRF safety checks."
                );
              }
              await route.abort("blockedbyclient");
              return;
            }
            recordBlockedRequest(blockedRequestState, error);
            await route.abort("blockedbyclient");
            return;
          }
        }

        const scopedHeaders = applyScopedAuthHeaders({
          requestUrl: request.url(),
          targetUrl: authScopeUrl,
          requestHeaders: request.headers(),
          authHeaders: extraHeaders
        });

        await route.continue({ headers: scopedHeaders });
      });
    }

    const createdPage = await context.newPage();
    page = createdPage;
    blockedRequestStates.set(createdPage, blockedRequestState);
    watchDocumentFailures(createdPage, blockedRequestState);
    if (options.targetPolicy?.observeUrl) {
      pageUrlObservers.set(createdPage, options.targetPolicy.observeUrl);
    }
    const runtimeSignals = createRuntimeSignalCollector(createdPage);
    createdPage.setDefaultNavigationTimeout(config.timeouts.navigationMs);
    createdPage.setDefaultTimeout(config.timeouts.actionMs);

    const retryCount = config.retries?.count ?? 1;
    const retryDelayMs = config.retries?.delayMs ?? 2000;

    logger.debug(`Navigating to ${sanitizeUrlForDisplay(navigationUrl)}`);
    await retry(
      () =>
        runWithBlockedRequestHandling(createdPage, async () => {
          discardAbandonedNavigationFailure(createdPage);
          const response = await createdPage.goto(navigationUrl, { waitUntil: "load" });
          assertSuccessfulNavigationResponse(response, navigationUrl);
        }),
      {
        maxRetries: retryCount,
        baseDelayMs: retryDelayMs,
        logger,
        isRetryable: (error) =>
          !(error instanceof UsageError) && !(error instanceof ResolverPinningRequiredError)
      }
    );

    const resolvedTarget = await navigationTargetVerifier.verify(
      createdPage.url(),
      "final navigation target"
    );
    const resolvedHostname = normalizeUrlHostname(resolvedTarget?.url ?? createdPage.url());
    if (!activePinnedHosts.has(resolvedHostname)) {
      addVerifiedResolverHost(
        initialTrustedHosts,
        resolvedHostname,
        resolvedTarget?.hostResolverRules ?? null,
        "Playwright"
      );
      if (resolvedTarget?.hostResolverRules) {
        throw new ResolverPinningRequiredError(resolvedHostname);
      }
      activePinnedHosts.set(resolvedHostname, null);
    }

    return {
      browser,
      context,
      page: createdPage,
      runtimeSignals,
      resolvedTarget
    };
  } catch (error) {
    await closeQuietly(page, logger, "page");
    await closeQuietly(context, logger, "context");
    await closeQuietly(browser, logger, "browser");
    throw error;
  }
}

export async function openPage(
  url: string,
  config: Config,
  logger: Logger,
  auth: AuditAuth | null = null,
  options: BrowserLaunchOptions = {}
): Promise<{
  browser: Browser;
  page: Page;
  runtimeSignals: RuntimeSignalCollector;
  resolvedUrl: string;
  resolvedHostResolverRules: string | null;
}> {
  const resolverPinningState = options.resolverPinningState ?? {
    verifiedHosts: new Map<string, string | null>(),
    relaunchCount: 0
  };
  const initialTrustedHosts = resolverPinningState.verifiedHosts;
  if (
    options.hostResolverRules !== undefined &&
    !initialTrustedHosts.has(normalizeUrlHostname(url))
  ) {
    addVerifiedResolverHost(
      initialTrustedHosts,
      normalizeUrlHostname(url),
      options.hostResolverRules ?? null,
      "Playwright"
    );
  }

  let currentLaunchHostResolverRules = combineHostResolverRules(initialTrustedHosts);
  const authScopeUrl = new URL(url).toString();
  let navigation: OpenPageNavigationResult | null = null;

  try {
    for (;;) {
      let attemptNavigation: OpenPageNavigationResult | null = null;
      try {
        attemptNavigation = await launchNavigatedPage(
          url,
          authScopeUrl,
          currentLaunchHostResolverRules,
          config,
          logger,
          auth,
          options,
          initialTrustedHosts
        );
        await applyStabilityOverrides(attemptNavigation.page);
        await attemptNavigation.page.waitForTimeout(config.timeouts.waitAfterLoadMs);
        assertNoBlockedBrowserRequest(attemptNavigation.page);
        navigation = attemptNavigation;
        break;
      } catch (error) {
        await closeQuietly(attemptNavigation?.page ?? null, logger, "page");
        await closeQuietly(attemptNavigation?.context ?? null, logger, "context");
        await closeQuietly(attemptNavigation?.browser ?? null, logger, "browser");
        if (!(error instanceof ResolverPinningRequiredError) || !options.targetPolicy) {
          throw error;
        }
        assertResolverRelaunchAvailable(
          "Playwright",
          resolverPinningState.relaunchCount,
          error.hostname
        );
        resolverPinningState.relaunchCount += 1;
        currentLaunchHostResolverRules = combineHostResolverRules(initialTrustedHosts);
        logger.debug(`Relaunching Playwright browser with resolver pin for ${error.hostname}`);
      }
    }

    if (!navigation) {
      throw new Error("Playwright navigation did not produce a page.");
    }
    const resolvedUrl = navigation.resolvedTarget?.url ?? navigation.page.url();
    const resolvedHostResolverRules = options.targetPolicy
      ? (initialTrustedHosts.get(normalizeUrlHostname(resolvedUrl)) ?? null)
      : null;

    return {
      browser: navigation.browser,
      page: navigation.page,
      runtimeSignals: navigation.runtimeSignals,
      resolvedUrl,
      resolvedHostResolverRules
    };
  } catch (error) {
    await closeQuietly(navigation?.page ?? null, logger, "page");
    await closeQuietly(navigation?.context ?? null, logger, "context");
    await closeQuietly(navigation?.browser ?? null, logger, "browser");
    throw error;
  }
}

export async function runPlaywrightLifecycle<T>(
  url: string,
  config: Config,
  logger: Logger,
  auth: AuditAuth | null,
  options: BrowserLaunchOptions,
  run: (opened: Awaited<ReturnType<typeof openPage>>) => Promise<T>
): Promise<T> {
  const resolverPinningState = options.resolverPinningState ?? {
    verifiedHosts: new Map<string, string | null>(),
    relaunchCount: 0
  };

  for (;;) {
    let opened: Awaited<ReturnType<typeof openPage>> | null = null;
    try {
      opened = await openPage(url, config, logger, auth, {
        ...options,
        resolverPinningState
      });
      const currentAttempt = opened;
      try {
        return await runWithBlockedRequestHandling(currentAttempt.page, () => run(currentAttempt));
      } finally {
        pageUrlObservers.get(currentAttempt.page)?.(currentAttempt.page.url());
      }
    } catch (error) {
      if (!(error instanceof ResolverPinningRequiredError) || !options.targetPolicy) {
        throw error;
      }
      assertResolverRelaunchAvailable(
        "Playwright",
        resolverPinningState.relaunchCount,
        error.hostname
      );
      resolverPinningState.relaunchCount += 1;
      logger.debug(`Relaunching Playwright browser with resolver pin for ${error.hostname}`);
    } finally {
      await closeQuietly(opened?.browser ?? null, logger, "browser");
    }
  }
}

async function captureScreenshot(
  page: Page,
  baseUrl: string,
  shot: ScreenshotDefinition,
  screenshotBaseName: string,
  outDir: string,
  logger: Logger,
  retryCount: number,
  retryDelayMs: number,
  actionTimeoutMs: number
): Promise<ScreenshotResult> {
  const url = resolveUrl(baseUrl, shot.path);
  logger.debug(`Capturing screenshot ${shot.name} -> ${sanitizeUrlForDisplay(url)}`);
  pageUrlObservers.get(page)?.(url);
  assertNoBlockedBrowserRequest(page);
  await retry(
    () =>
      runWithBlockedRequestHandling(page, async () => {
        discardAbandonedNavigationFailure(page);
        const response = await page.goto(url, { waitUntil: "load" });
        assertSuccessfulNavigationResponse(response, url);
      }),
    {
      maxRetries: retryCount,
      baseDelayMs: retryDelayMs,
      logger,
      isRetryable: (error) =>
        !(error instanceof UsageError) && !(error instanceof ResolverPinningRequiredError)
    }
  );
  await applyStabilityOverrides(page);

  if (shot.waitForSelector) {
    await page.waitForSelector(shot.waitForSelector, { timeout: actionTimeoutMs });
  }
  if (shot.waitForTimeoutMs) {
    await page.waitForTimeout(shot.waitForTimeoutMs);
  }
  await page.waitForTimeout(250);
  assertNoBlockedBrowserRequest(page);
  pageUrlObservers.get(page)?.(page.url());

  const filename = `${screenshotBaseName}.png`;
  const filePath = path.join(outDir, filename);
  validateResolvedPathWithinBase(filePath, outDir);
  await page.screenshot({ path: filePath, fullPage: shot.fullPage, animations: "disabled" });

  return {
    name: shot.name,
    path: filePath,
    url,
    fullPage: shot.fullPage
  };
}

async function getScrollHeight(page: Page): Promise<number> {
  const value = await page.evaluate(() => {
    const body = document.body;
    const root = document.documentElement;
    const bodyHeight = body ? body.scrollHeight : 0;
    const rootHeight = root ? root.scrollHeight : 0;
    return Math.max(bodyHeight, rootHeight);
  });
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function buildSegmentOffsets(
  totalHeight: number,
  viewportHeight: number,
  maxScreenshots: number
): number[] {
  if (maxScreenshots <= 1 || viewportHeight <= 0) {
    return [];
  }

  const maxOffset = Math.max(0, totalHeight - viewportHeight);
  if (maxOffset === 0) {
    return [];
  }

  const desiredExtraCount = Math.max(0, Math.min(maxScreenshots - 1, MAX_SEGMENT_CAPTURE_POINTS));
  const offsets = new Set<number>();

  for (let index = 1; index <= desiredExtraCount; index += 1) {
    const progress = index / desiredExtraCount;
    const offset = Math.round(maxOffset * progress);
    offsets.add(offset);
  }

  return Array.from(offsets).sort((left, right) => left - right);
}

function claimScreenshotBaseName(base: string, reserved: Set<string>): string {
  let candidate = base;
  for (let suffix = 2; reserved.has(candidate); suffix += 1) {
    candidate = `${base}-${String(suffix).padStart(2, "0")}`;
  }
  reserved.add(candidate);
  return candidate;
}

async function captureViewportSegments(
  page: Page,
  shot: ScreenshotDefinition,
  screenshotBaseName: string,
  reserved: Set<string>,
  outDir: string,
  url: string,
  maxScreenshotsPerPath: number
): Promise<ScreenshotResult[]> {
  const viewport = page.viewportSize();
  const viewportHeight = viewport?.height ?? 0;
  const scrollHeight = await getScrollHeight(page);
  const offsets = buildSegmentOffsets(scrollHeight, viewportHeight, maxScreenshotsPerPath);

  const results: ScreenshotResult[] = [];
  for (let index = 0; index < offsets.length; index += 1) {
    const offset = offsets[index]!;
    await page.evaluate((y) => {
      window.scrollTo(0, y);
    }, offset);
    await page.waitForTimeout(120);
    assertNoBlockedBrowserRequest(page);

    const segment = `${screenshotBaseName}--vp-${String(index + 1).padStart(2, "0")}`;
    const filename = `${claimScreenshotBaseName(segment, reserved)}.png`;
    const filePath = path.join(outDir, filename);
    validateResolvedPathWithinBase(filePath, outDir);
    await page.screenshot({ path: filePath, fullPage: false, animations: "disabled" });
    results.push({
      name: `${shot.name} viewport ${index + 1}`,
      path: filePath,
      url,
      fullPage: false
    });
  }

  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  assertNoBlockedBrowserRequest(page);

  return results;
}

export async function captureScreenshots(
  page: Page,
  baseUrl: string,
  config: Config,
  outDir: string,
  logger: Logger
): Promise<ScreenshotResult[]> {
  await ensureDir(outDir);

  const retryCount = config.retries?.count ?? 1;
  const retryDelayMs = config.retries?.delayMs ?? 2000;
  const actionTimeoutMs = config.timeouts?.actionMs ?? 10000;
  const screenshotGalleryEnabled = config.screenshotGallery?.enabled ?? false;
  const maxScreenshotsPerPath = config.screenshotGallery?.maxScreenshotsPerPath ?? 12;

  const results: ScreenshotResult[] = [];
  // Reserve configured names before duplicates, and all primary captures before variable galleries.
  const requested = config.screenshots.map((shot) => sanitizeName(shot.name) || "screenshot");
  const reserved = new Set(requested);
  const baseNames = requested.map((base, index) =>
    requested.indexOf(base) === index ? base : claimScreenshotBaseName(base, reserved)
  );
  for (const [index, shot] of config.screenshots.entries()) {
    const screenshotBaseName = baseNames[index]!;
    const result = await captureScreenshot(
      page,
      baseUrl,
      shot,
      screenshotBaseName,
      outDir,
      logger,
      retryCount,
      retryDelayMs,
      actionTimeoutMs
    );
    results.push(result);

    if (screenshotGalleryEnabled && shot.fullPage) {
      const galleryResults = await captureViewportSegments(
        page,
        shot,
        screenshotBaseName,
        reserved,
        outDir,
        result.url,
        maxScreenshotsPerPath
      );
      results.push(...galleryResults);
    }
  }
  return results;
}
