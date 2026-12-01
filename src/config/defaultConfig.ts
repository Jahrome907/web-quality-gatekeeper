import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
export const packagedDefaultConfigPath = realpathSync(
  require.resolve("web-quality-gatekeeper/configs/default.json")
);

export function resolveConfigPath(explicitPath?: string): string {
  if (explicitPath !== undefined) {
    return path.resolve(explicitPath);
  }
  const workspaceDefault = path.resolve("configs/default.json");
  return existsSync(workspaceDefault) ? workspaceDefault : packagedDefaultConfigPath;
}
