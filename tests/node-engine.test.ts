import { describe, expect, it } from "vitest";

async function loadNodeEngineHelpers(): Promise<{
  assertNodeEngine: (version?: string, range?: string) => { ok: boolean; message: string };
  satisfiesMinimumNode: (version: string, range: string) => boolean;
}> {
  return import("../scripts/ci/assert-node-engine.mjs");
}

describe("Node engine preflight", () => {
  it("matches package engine floor semantics", async () => {
    const { satisfiesMinimumNode } = await loadNodeEngineHelpers();

    expect(satisfiesMinimumNode("22.19.0", ">=22.19")).toBe(true);
    expect(satisfiesMinimumNode("22.19.1", ">=22.19")).toBe(true);
    expect(satisfiesMinimumNode("24.0.0", ">=22.19")).toBe(true);
    expect(satisfiesMinimumNode("22.18.9", ">=22.19")).toBe(false);
  });

  it("returns a release-preflight failure for unsupported Node versions", async () => {
    const { assertNodeEngine } = await loadNodeEngineHelpers();

    expect(assertNodeEngine("22.18.9", ">=22.19")).toMatchObject({
      ok: false,
      message:
        "Node.js 22.18.9 does not satisfy package engines.node >=22.19. Use Node.js 22.19 or later before running release validation."
    });
  });

  it("accepts supported Node versions", async () => {
    const { assertNodeEngine } = await loadNodeEngineHelpers();

    expect(assertNodeEngine("24.0.0", ">=22.19")).toMatchObject({
      ok: true,
      message: "Node.js 24.0.0 satisfies >=22.19."
    });
  });
});
