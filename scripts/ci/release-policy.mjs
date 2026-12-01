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
  const match =
    /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(
      version
    );
  if (!match) throw new Error(`Invalid release version: ${version}`);
  const prerelease = match[4]?.split(".").map((part) => {
    if (/^0\d+$/.test(part)) throw new Error(`Invalid prerelease version: ${version}`);
    return /^\d+$/.test(part) ? BigInt(part) : part;
  });
  return { core: match.slice(1, 4).map(BigInt), prerelease };
}

function compareParts(left, right) {
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] === right[i]) continue;
    if (typeof left[i] !== typeof right[i]) return typeof left[i] === "bigint" ? -1 : 1;
    return left[i] < right[i] ? -1 : 1;
  }
  return left.length - right.length;
}

function compareVersions(left, right) {
  const core = compareParts(left.core, right.core);
  if (core) return core;
  if (!left.prerelease) return right.prerelease ? 1 : 0;
  if (!right.prerelease) return -1;
  return compareParts(left.prerelease, right.prerelease);
}

export function releaseChannel(tag, latest, distTags = {}) {
  const candidate = parseVersion(tag);
  const current = parseVersion(latest);
  if (current.prerelease) throw new Error(`Expected a stable latest release, received ${latest}.`);
  let channel = "latest";
  if (candidate.prerelease) channel = "next";
  else if (compareVersions(candidate, current) < 0) channel = `maintenance-v${candidate.core[0]}`;
  const destination = distTags[channel];
  if (destination && compareVersions(candidate, parseVersion(destination)) < 0) {
    throw new Error(`Refusing to move npm ${channel} backward from ${destination} to ${tag}.`);
  }
  return channel;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [tag, latestOrFlag, registryTags] = process.argv.slice(2);
  const distTags = latestOrFlag === "--npm" ? JSON.parse(registryTags) : {};
  const latest = latestOrFlag === "--npm" ? distTags.latest : latestOrFlag;
  process.stdout.write(releaseChannel(tag, latest, distTags) + "\n");
}
