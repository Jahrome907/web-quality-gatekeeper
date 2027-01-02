import path from "node:path";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import { DEFAULT_PIXELMATCH_INCLUDE_AA, DEFAULT_PIXELMATCH_THRESHOLD } from "../config/schema.js";
import {
  copyFileSafe,
  ensureDir,
  pathExists,
  validateResolvedPathWithinBase,
  writeJson
} from "../utils/fs.js";
import type { Logger } from "../utils/logger.js";
import type { ScreenshotResult } from "./playwright.js";

// Retain the historic value so consumers can read existing v2 reports.
export type VisualDiffEngineName = "pixelmatch" | "native-rust";

// Security: Baseline manifest for integrity verification
interface BaselineManifest {
  version: 1;
  generatedAt: string;
  checksums: Record<string, string>;
}

interface LoadedBaselineManifest {
  manifest: BaselineManifest | null;
  corrupt: boolean;
}

const MANIFEST_FILENAME = "baseline-manifest.json";

function computeSha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function isBaselineManifest(value: unknown): value is BaselineManifest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 1 || typeof candidate.generatedAt !== "string") {
    return false;
  }

  const checksums = candidate.checksums;
  if (typeof checksums !== "object" || checksums === null || Array.isArray(checksums)) {
    return false;
  }

  return Object.values(checksums).every((entry) => typeof entry === "string");
}

async function loadBaselineManifest(baselineDir: string): Promise<LoadedBaselineManifest> {
  const manifestPath = path.join(baselineDir, MANIFEST_FILENAME);
  validateResolvedPathWithinBase(manifestPath, baselineDir);
  if (!(await pathExists(manifestPath))) {
    return { manifest: null, corrupt: false };
  }

  try {
    const raw = await readFile(manifestPath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!isBaselineManifest(parsed)) {
      return { manifest: null, corrupt: true };
    }
    return { manifest: parsed, corrupt: false };
  } catch {
    return { manifest: null, corrupt: true };
  }
}

async function saveManifest(baselineDir: string, checksums: Record<string, string>): Promise<void> {
  const manifest: BaselineManifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    checksums
  };
  const manifestPath = path.join(baselineDir, MANIFEST_FILENAME);
  validateResolvedPathWithinBase(manifestPath, baselineDir);
  await writeJson(manifestPath, manifest);
}

function checksumsSignature(checksums: Record<string, string>): string {
  const entries = Object.entries(checksums).sort((left, right) => left[0].localeCompare(right[0]));
  return JSON.stringify(entries);
}

interface BaselineChecksums {
  recorded: Record<string, string>;
  current: Record<string, string>;
  backfilled: number;
  corrupt: boolean;
}

// Security: Load existing manifest for integrity verification and backfill.
async function loadChecksums(baselineDir: string): Promise<BaselineChecksums> {
  const { manifest, corrupt } = await loadBaselineManifest(baselineDir);
  const recorded = manifest?.checksums ?? {};
  const current = { ...recorded };
  let backfilled = 0;

  if (!corrupt) {
    for (const fileName of await readdir(baselineDir)) {
      // Backfill only absent entries. An empty recorded checksum must fail verification.
      if (!fileName.toLowerCase().endsWith(".png") || current[fileName] !== undefined) {
        continue;
      }
      const baselinePath = path.join(baselineDir, fileName);
      validateResolvedPathWithinBase(baselinePath, baselineDir);
      if (!(await pathExists(baselinePath))) {
        continue;
      }
      current[fileName] = computeSha256(await readFile(baselinePath));
      backfilled += 1;
    }
  }

  return { recorded, current, backfilled, corrupt };
}

// Security: Save updated manifest with checksums only if changes were detected.
async function saveChecksums(
  baselineDir: string,
  { recorded, current, backfilled }: BaselineChecksums,
  logger: Logger
): Promise<void> {
  const checksums: Record<string, string> = {};
  for (const [fileName, checksum] of Object.entries(current)) {
    const baselinePath = path.join(baselineDir, fileName);
    validateResolvedPathWithinBase(baselinePath, baselineDir);
    if (await pathExists(baselinePath)) {
      checksums[fileName] = checksum;
    }
  }

  const count = Object.keys(checksums).length;
  if (count === 0 || checksumsSignature(recorded) === checksumsSignature(checksums)) {
    return;
  }
  await saveManifest(baselineDir, checksums);
  logger.debug(
    `Updated baseline integrity manifest with ${count} checksums` +
      (backfilled > 0 ? ` (${backfilled} backfilled)` : "")
  );
}

export type VisualStatus = "baseline_created" | "baseline_updated" | "diffed";

export interface VisualDiffResult {
  name: string;
  currentPath: string;
  baselinePath: string;
  diffPath: string | null;
  mismatchRatio: number | null;
  status: VisualStatus;
  engine?: VisualDiffEngineName;
}

export interface VisualDiffSummary {
  results: VisualDiffResult[];
  threshold: number;
  failed: boolean;
  maxMismatchRatio: number;
}

export interface PixelmatchRuntimeOptions {
  includeAA: boolean;
  threshold: number;
}

export interface VisualIgnoreRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisualDiffRuntimeOptions {
  pixelmatch?: Partial<PixelmatchRuntimeOptions>;
  ignoreRegions?: VisualIgnoreRegion[];
}

function normalizePng(png: PNG, width: number, height: number): PNG {
  if (png.width === width && png.height === height) {
    return png;
  }
  const normalized = new PNG({ width, height });
  PNG.bitblt(png, normalized, 0, 0, png.width, png.height, 0, 0);
  return normalized;
}

async function writePng(filePath: string, png: PNG): Promise<void> {
  const buffer = PNG.sync.write(png);
  await writeFile(filePath, buffer);
}

export function calculateMismatchRatio(
  diffPixels: number,
  width: number,
  height: number,
  ignoredPixels: number = 0
): number {
  const totalPixels = width * height;
  const comparablePixels = Math.max(0, totalPixels - ignoredPixels);
  if (comparablePixels === 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, diffPixels / comparablePixels));
}

interface ClippedRegion {
  startX: number;
  endX: number;
  startY: number;
  endY: number;
}

function clipRegion(
  region: VisualIgnoreRegion,
  width: number,
  height: number
): ClippedRegion | null {
  const startX = Math.max(0, Math.min(width, region.x));
  const startY = Math.max(0, Math.min(height, region.y));
  const endX = Math.max(0, Math.min(width, region.x + region.width));
  const endY = Math.max(0, Math.min(height, region.y + region.height));
  if (startX >= endX || startY >= endY) {
    return null;
  }
  return { startX, endX, startY, endY };
}

function applyIgnoreRegionsMask(
  baseline: PNG,
  current: PNG,
  diff: PNG,
  regions: VisualIgnoreRegion[]
): number {
  if (regions.length === 0) {
    return 0;
  }

  const width = baseline.width;
  const height = baseline.height;
  const masked = new Uint8Array(width * height);
  let maskedPixels = 0;

  for (const region of regions) {
    const clipped = clipRegion(region, width, height);
    if (!clipped) {
      continue;
    }

    for (let y = clipped.startY; y < clipped.endY; y += 1) {
      for (let x = clipped.startX; x < clipped.endX; x += 1) {
        const pixelIndex = y * width + x;
        if (masked[pixelIndex] === 1) {
          continue;
        }
        masked[pixelIndex] = 1;
        maskedPixels += 1;

        const byteIndex = pixelIndex * 4;
        current.data[byteIndex] = baseline.data[byteIndex] ?? 0;
        current.data[byteIndex + 1] = baseline.data[byteIndex + 1] ?? 0;
        current.data[byteIndex + 2] = baseline.data[byteIndex + 2] ?? 0;
        current.data[byteIndex + 3] = baseline.data[byteIndex + 3] ?? 0;
        diff.data[byteIndex] = 0;
        diff.data[byteIndex + 1] = 0;
        diff.data[byteIndex + 2] = 0;
        diff.data[byteIndex + 3] = 0;
      }
    }
  }

  return maskedPixels;
}

export async function runVisualDiff(
  screenshots: ScreenshotResult[],
  baselineDir: string,
  diffDir: string,
  setBaseline: boolean,
  threshold: number,
  logger: Logger,
  options: VisualDiffRuntimeOptions = {}
): Promise<VisualDiffSummary> {
  const baselines = await Promise.all(
    screenshots.map(async (shot) => {
      const baselinePath = path.join(baselineDir, path.basename(shot.path));
      validateResolvedPathWithinBase(baselinePath, baselineDir);
      return { shot, baselinePath, exists: await pathExists(baselinePath) };
    })
  );

  if (setBaseline) {
    return {
      results: baselines.map(({ shot, baselinePath, exists }) => ({
        name: shot.name,
        currentPath: shot.path,
        baselinePath,
        diffPath: null,
        mismatchRatio: null,
        status: exists ? "baseline_updated" : "baseline_created"
      })),
      threshold,
      failed: false,
      maxMismatchRatio: 0
    };
  }

  const missing = baselines.filter(({ exists }) => !exists).map(({ shot }) => shot.name);
  if (missing.length > 0) {
    const label = missing.length === 1 ? "baseline is" : "baselines are";
    throw new Error(
      `Visual ${label} missing for ${missing.join(", ")}. ` +
        "Run with --set-baseline after reviewing the screenshot."
    );
  }

  await ensureDir(baselineDir);
  await ensureDir(diffDir);

  const pixelmatchIncludeAA = options.pixelmatch?.includeAA ?? DEFAULT_PIXELMATCH_INCLUDE_AA;
  const pixelmatchThreshold = options.pixelmatch?.threshold ?? DEFAULT_PIXELMATCH_THRESHOLD;
  const ignoreRegions = options.ignoreRegions ?? [];

  const checksums = await loadChecksums(baselineDir);
  if (checksums.corrupt) {
    logger.warn(
      "Baseline integrity manifest is unreadable or invalid; skipping visual comparisons until baselines are reset or rewritten."
    );
  }

  const results: VisualDiffResult[] = [];
  let failed = false;
  let maxMismatchRatio = 0;

  for (const { shot, baselinePath } of baselines) {
    const baseName = path.basename(shot.path);
    const diffPath = path.join(diffDir, baseName);
    validateResolvedPathWithinBase(diffPath, diffDir);

    if (!(await pathExists(baselinePath))) {
      throw new Error(
        `Visual baseline disappeared for ${shot.name} before comparison. ` +
          "Restore it or run with --set-baseline after reviewing the screenshot."
      );
    }

    if (checksums.corrupt) {
      logger.warn(
        `Skipping comparison for ${shot.name} because baseline integrity metadata is corrupt.`
      );
      failed = true;
      results.push({
        name: shot.name,
        currentPath: shot.path,
        baselinePath,
        diffPath: null,
        mismatchRatio: null,
        status: "diffed"
      });
      continue;
    }

    // Decode the exact bytes verified here, even if the file changes afterward.
    const expectedHash = checksums.current[baseName];
    const baselineBytes = await readFile(baselinePath);
    const actualHash = computeSha256(baselineBytes);
    if (expectedHash !== undefined && actualHash !== expectedHash) {
      logger.warn(
        `Baseline integrity check failed for ${baseName}. ` +
          `Expected: ${expectedHash.slice(0, 12)}..., Got: ${actualHash.slice(0, 12)}...`
      );
      logger.warn(`Skipping comparison for ${shot.name} due to integrity failure`);
      failed = true;
      results.push({
        name: shot.name,
        currentPath: shot.path,
        baselinePath,
        diffPath: null,
        mismatchRatio: null,
        status: "diffed"
      });
      continue;
    }

    if (expectedHash === undefined) {
      checksums.current[baseName] = actualHash;
      checksums.backfilled += 1;
    }

    const currentPng = PNG.sync.read(await readFile(shot.path));
    const baselinePng = PNG.sync.read(baselineBytes);
    const width = Math.max(currentPng.width, baselinePng.width);
    const height = Math.max(currentPng.height, baselinePng.height);
    const currentNormalized = normalizePng(currentPng, width, height);
    const baselineNormalized = normalizePng(baselinePng, width, height);
    const diff = new PNG({ width, height });
    const ignoredPixels = applyIgnoreRegionsMask(
      baselineNormalized,
      currentNormalized,
      diff,
      ignoreRegions
    );

    const diffPixels = pixelmatch(
      baselineNormalized.data,
      currentNormalized.data,
      diff.data,
      width,
      height,
      {
        includeAA: pixelmatchIncludeAA,
        threshold: pixelmatchThreshold
      }
    );

    const mismatchRatio = calculateMismatchRatio(diffPixels, width, height, ignoredPixels);
    await writePng(diffPath, diff);

    maxMismatchRatio = Math.max(maxMismatchRatio, mismatchRatio);
    if (mismatchRatio > threshold) {
      failed = true;
    }

    results.push({
      name: shot.name,
      currentPath: shot.path,
      baselinePath,
      diffPath,
      mismatchRatio,
      status: "diffed",
      engine: "pixelmatch"
    });
  }

  await saveChecksums(baselineDir, checksums, logger);

  return {
    results,
    threshold,
    failed,
    maxMismatchRatio
  };
}

/** Writes the images approved by runVisualDiff. Call it once every audited page has succeeded. */
export async function writeBaselines(
  results: VisualDiffResult[],
  baselineDir: string,
  logger: Logger
): Promise<void> {
  await ensureDir(baselineDir);
  const checksums = await loadChecksums(baselineDir);
  for (const { name, currentPath, baselinePath, status } of results) {
    validateResolvedPathWithinBase(baselinePath, baselineDir);
    logger.debug(`Writing baseline for ${name} (${status})`);
    await copyFileSafe(currentPath, baselinePath);
    checksums.current[path.basename(baselinePath)] = computeSha256(await readFile(baselinePath));
  }
  await saveChecksums(baselineDir, checksums, logger);
}
