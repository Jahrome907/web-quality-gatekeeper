import { pathToFileURL } from "node:url";
import process from "node:process";

export function verifyReleaseBranch({ repository, tag, commit, allowAncestor = false, api }) {
  const branch = tag.startsWith("v5.") ? "release/5.x" : "main";
  const repo = `repos/${repository}`;
  const source = api(`${repo}/branches/${encodeURIComponent(branch)}`);
  const tip = source.commit?.sha;
  if (source.name !== branch || source.protected !== true || !/^[a-f0-9]{40}$/.test(tip ?? "")) {
    throw new Error(`Release branch ${branch} must be protected.`);
  }
  if (tip === commit) return;
  if (allowAncestor) {
    const comparison = api(`${repo}/compare/${commit}...${tip}`);
    if (comparison.status === "ahead" && comparison.merge_base_commit?.sha === commit) return;
  }
  throw new Error(
    allowAncestor
      ? `Release commit must be reachable from ${branch}.`
      : `Release tag must point to the current ${branch} commit.`
  );
}

function parseVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  if (!match) throw new Error(`Invalid release version: ${version}`);
  return { core: match.slice(1, 4).map(BigInt), prerelease: Boolean(match[4]) };
}

export function releaseChannel(tag, latest) {
  const candidate = parseVersion(tag);
  if (candidate.prerelease) return "next";
  const current = parseVersion(latest);
  if (current.prerelease) throw new Error(`Expected a stable latest release, received ${latest}.`);
  for (let i = 0; i < candidate.core.length; i++) {
    if (candidate.core[i] > current.core[i]) return "latest";
    if (candidate.core[i] < current.core[i]) return `maintenance-v${candidate.core[0]}`;
  }
  return "latest";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(releaseChannel(process.argv[2], process.argv[3]) + "\n");
}
