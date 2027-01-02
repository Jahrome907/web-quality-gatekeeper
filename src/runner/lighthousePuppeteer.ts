import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

export interface PuppeteerRequestLike {
  isNavigationRequest: () => boolean;
  url: () => string;
  headers: () => Record<string, string>;
  continue: (overrides?: { headers?: Record<string, string> }) => Promise<void>;
  abort: (errorCode?: string) => Promise<void>;
}

export interface PuppeteerPageLike {
  setRequestInterception: (value: boolean) => Promise<void>;
  on: (event: "request", handler: (request: PuppeteerRequestLike) => Promise<void>) => void;
  close: () => Promise<void>;
}

export interface PuppeteerBrowserLike {
  newPage: () => Promise<PuppeteerPageLike>;
  disconnect: () => Promise<void>;
}

interface PuppeteerModuleLike {
  connect: (options: { browserURL: string; defaultViewport: null }) => Promise<PuppeteerBrowserLike>;
}

export async function loadLighthousePuppeteer(): Promise<PuppeteerModuleLike> {
  // Resolve Puppeteer from the Lighthouse installation only when its browser is needed.
  const lighthouseEntry = createRequire(import.meta.url).resolve("lighthouse");
  const puppeteerEntry = createRequire(lighthouseEntry).resolve("puppeteer-core");
  const puppeteerModule = await import(pathToFileURL(puppeteerEntry).href);
  return (puppeteerModule.default ?? puppeteerModule) as PuppeteerModuleLike;
}
