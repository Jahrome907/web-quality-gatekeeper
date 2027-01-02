import type { Server } from "node:http";
import { mkdir, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

async function loadCiShared(): Promise<{
  cleanupRepoRootNoise: (options?: {
    root?: string;
    scratchPrefixes?: string[];
    staleAfterMs?: number;
  }) => Promise<void>;
  removePathWithRetry: (
    targetPath: string,
    options?: {
      recursive?: boolean;
      force?: boolean;
      maxAttempts?: number;
      baseDelayMs?: number;
      rmImpl?: (
        targetPath: string,
        options: { recursive: boolean; force: boolean }
      ) => Promise<void>;
    }
  ) => Promise<void>;
  closeFixtureServer: (server: Server) => Promise<void>;
  runChecked: (
    command: string,
    args: string[],
    options?: {
      env?: Record<string, string>;
      timeout?: number;
      cwd?: string;
    }
  ) => Promise<{ stdout: string; stderr: string }>;
  startFixtureServer: (
    directory?: string,
    options?: {
      port?: number;
    }
  ) => Promise<{ server: Server; url: string }>;
}> {
  return import("../scripts/ci/_shared.mjs");
}

describe("ci shared helpers", () => {
  it("preserves inherited environment variables when extending env overrides", async () => {
    const { runChecked } = await loadCiShared();
    const originalValue = process.env.WQG_RUNCHECKED_PARENT;
    process.env.WQG_RUNCHECKED_PARENT = "parent-value";

    try {
      const { stdout } = await runChecked(
        "node",
        [
          "--input-type=module",
          "--eval",
          [
            "console.log(JSON.stringify({",
            "  parent: process.env.WQG_RUNCHECKED_PARENT,",
            "  child: process.env.WQG_RUNCHECKED_CHILD,",
            "  pathPresent: typeof process.env.PATH === 'string' && process.env.PATH.length > 0",
            "}));"
          ].join("\n")
        ],
        {
          env: {
            WQG_RUNCHECKED_CHILD: "child-value"
          }
        }
      );

      expect(JSON.parse(stdout)).toEqual({
        parent: "parent-value",
        child: "child-value",
        pathPresent: true
      });
    } finally {
      if (originalValue === undefined) {
        delete process.env.WQG_RUNCHECKED_PARENT;
      } else {
        process.env.WQG_RUNCHECKED_PARENT = originalValue;
      }
    }
  });

  it("allows callers to override the default command timeout", async () => {
    const { runChecked } = await loadCiShared();
    const startedAt = Date.now();

    const { stdout } = await runChecked(
      "node",
      [
        "--input-type=module",
        "--eval",
        'await new Promise((resolve) => setTimeout(resolve, 150)); console.log("done");'
      ],
      {
        timeout: 1000
      }
    );

    expect(stdout.trim()).toBe("done");
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(125);
  });

  it("cleans only stale repo-root noise directories without touching fresh or unrelated folders", async () => {
    const { cleanupRepoRootNoise } = await loadCiShared();
    const staleTemp = path.join(process.cwd(), ".tmp-ci-shared-action-local-test");
    const freshTemp = path.join(process.cwd(), ".tmp-ci-shared-action-local-fresh");
    const otherScratch = path.join(process.cwd(), ".tmp-pack-smoke-ci-shared-test");
    const staleLeak =
      process.platform === "win32"
        ? null
        : path.join(process.cwd(), [
            "\\\\wsl" + ".localhost",
            "Ubuntu",
            "home",
            "user",
            "projects",
            "web-quality-gatekeeper",
            "undefined",
            "Users",
            "undefined",
            "App" + "Data",
            "Local",
            "lighthouse.12345678"
          ].join("\\"));
    const unrelated = path.join(process.cwd(), ".tmp-kept-ci-shared-test");

    await mkdir(staleTemp, { recursive: true });
    await mkdir(freshTemp, { recursive: true });
    await mkdir(otherScratch, { recursive: true });
    if (staleLeak) {
      await mkdir(staleLeak, { recursive: true });
    }
    await mkdir(unrelated, { recursive: true });
    const staleTimestamp = new Date(Date.now() - 5_000);
    await utimes(staleTemp, staleTimestamp, staleTimestamp);
    await utimes(otherScratch, staleTimestamp, staleTimestamp);
    if (staleLeak) {
      await utimes(staleLeak, staleTimestamp, staleTimestamp);
    }
    await utimes(unrelated, staleTimestamp, staleTimestamp);

    try {
      await cleanupRepoRootNoise({
        scratchPrefixes: [".tmp-ci-shared-action-local-"],
        staleAfterMs: 1_000
      });

      await expect(stat(staleTemp)).rejects.toMatchObject({
        code: "ENOENT"
      });
      await expect(stat(freshTemp)).resolves.toBeDefined();
      await expect(stat(otherScratch)).resolves.toBeDefined();
      if (staleLeak) {
        await expect(stat(staleLeak)).rejects.toMatchObject({
          code: "ENOENT"
        });
      }
      await expect(stat(unrelated)).resolves.toBeDefined();
    } finally {
      await rm(freshTemp, { recursive: true, force: true });
      await rm(otherScratch, { recursive: true, force: true });
      if (staleLeak) {
        await rm(staleLeak, { recursive: true, force: true });
      }
      await rm(unrelated, { recursive: true, force: true });
    }
  });

  it("retries transient Windows cleanup locks before failing repo smoke cleanup", async () => {
    const { removePathWithRetry } = await loadCiShared();
    let attempts = 0;
    const rmImpl = async () => {
      attempts += 1;
      if (attempts === 1) {
        const error = new Error("locked") as NodeJS.ErrnoException;
        error.code = "EBUSY";
        throw error;
      }
    };

    await expect(
      removePathWithRetry("C:\\repo\\.tmp-pack-smoke-test", {
        baseDelayMs: 0,
        rmImpl
      })
    ).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });

  it("keeps fixture server requests confined to the fixture root", async () => {
    const { closeFixtureServer, startFixtureServer } = await loadCiShared();
    const { server, url } = await startFixtureServer();

    try {
      const okResponse = await fetch(`${url}/index.html`);
      expect(okResponse.status).toBe(200);

      const traversalResponse = await fetch(`${url}/../../package.json`);
      expect(traversalResponse.status).toBe(404);
      await expect(traversalResponse.text()).resolves.toBe("Not Found");
    } finally {
      await closeFixtureServer(server);
    }
  });

  it("honors an explicit fixture server port", async () => {
    const { closeFixtureServer, startFixtureServer } = await loadCiShared();
    const probe = await startFixtureServer();
    await closeFixtureServer(probe.server);
    const port = Number(new URL(probe.url).port);
    expect(port).toBeGreaterThan(0);
    const { server, url } = await startFixtureServer(undefined, { port });

    try {
      expect(url).toBe(`http://127.0.0.1:${port}`);
      expect(server.address()).toMatchObject({ port });
    } finally {
      await closeFixtureServer(server);
    }
  });
});
