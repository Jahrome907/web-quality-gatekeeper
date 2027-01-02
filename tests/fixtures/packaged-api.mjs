// Run from the installed consumer so package self-resolution cannot mask a broken export.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, URL } from "node:url";

// In Node 24 these hooks also observe createRequire(...).resolve() in bundled adapters.
const engines = [];
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^(playwright|lighthouse|puppeteer-core)(\/|$)/.test(specifier)) engines.push(specifier);
    return nextResolve(specifier, context);
  }
});
const pkg = await import("web-quality-gatekeeper");
hooks.deregister();
assert.deepEqual(engines, [], "The public API should defer browser engines until an audit");
assert.equal(typeof pkg.runAudit, "function");
assert.equal(typeof pkg.SCHEMA_VERSION, "string");

const installed = new URL("./node_modules/web-quality-gatekeeper/", import.meta.url);
assert.equal(
  import.meta.resolve("web-quality-gatekeeper"),
  new URL("dist/index.js", installed).href
);
assert.equal(
  import.meta.resolve("web-quality-gatekeeper/cli"),
  new URL("dist/cli.js", installed).href
);
const require = createRequire(import.meta.url);
for (const directory of ["configs", "schemas"]) {
  const folder = new URL(directory + "/", installed);
  for (const file of readdirSync(folder, { recursive: true })) {
    if (!file.endsWith(".json")) continue;
    const subpath = directory + "/" + file.replaceAll("\\", "/");
    assert.equal(
      require.resolve("web-quality-gatekeeper/" + subpath),
      fileURLToPath(new URL(subpath, installed))
    );
  }
}
