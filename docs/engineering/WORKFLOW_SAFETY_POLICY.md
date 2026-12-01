# Workflow Safety Policy

This document defines the workflow hardening rules for repo-owned automation in `web-quality-gatekeeper`.

## Pinning Policy

- Repo-owned workflows under `.github/workflows/` pin third-party GitHub Actions to immutable commit SHAs.
- The composite Action in `action.yml` also pins third-party actions to immutable SHAs.
- Local actions (`uses: ./`) are exempt because they resolve inside this repository.
- Consumer-facing examples may use a published major reference such as `Jahrome907/web-quality-gatekeeper@v3` for readability. Examples for a future major must explicitly require its publication before use. Repo-owned automation stays pinned.

## Release Tag Policy

- Version tags must be annotated and have a signature GitHub reports as verified. Both publication workflows reject unsigned or lightweight tags and unavailable verification. They bind validation to the tag object and target commit, then recheck both before publishing. Published historical tags remain unchanged.
- Git tags matching stable release SemVer (`vX.Y.Z` or `vX.Y.Z+build`) may update the matching stable major tag (`vX`).
- Prerelease tags such as `vX.Y.Z-rc.1` may publish prereleases, but they must not move stable major tags.
- Major-tag movement is an explicit release-side effect and should remain gated by a stable-tag eligibility check.
- Exact release tags are protected from update and deletion by an active repository tag ruleset.
- GitHub Releases are immutable. The release workflow creates a draft, attaches all evidence assets, reverifies the exact tagged commit, and only then publishes the Release.
- The separately triggered npm publish path must verify that the release tag
  matches `package.json` before publishing.
- Npm publishing must be dispatched from protected `main`; verification code comes from that workflow commit, while package validation uses the verified release commit.
- The npm publish job must reverify the tagged commit and published GitHub Release immediately before invoking `npm publish`.
- GitHub Releases use the current tip of the protected `release/5.x` branch for v5 and `main` for other versions. An npm backfill requires the protected branch to still contain the signed commit.
- New stable versions advance `latest`. Older stable lines use `maintenance-v<major>` on npm, and prereleases use `next`. Publication refuses to move a dist-tag backward.
- npm publishing uses trusted publishing; the package must have this repository
  and `.github/workflows/npm-publish.yml` configured as a trusted publisher on
  npmjs.com before the manual publish workflow can succeed.

## Pages Deployment Policy

- Pages deployment is manually dispatched from `main` after its CI checks pass and deployment is approved.
- Pushes, pull requests, and package releases do not automatically deploy Pages.
- The deployment job rejects non-`main` refs and retains the protected `github-pages` environment.

## PR Comment Policy

- PR summary comments are best-effort and must not be a required success condition for the quality gate itself.
- Fork PRs are treated as comment-ineligible because GitHub provides read-only tokens there.
- Same-repo PRs may attempt commenting, but permission failures should degrade to notices rather than failing the workflow.

## Token And Permission Assumptions

- Read-only repository access is the default posture for validation steps whenever possible.
- Commenting paths require issue or pull-request write permissions and only run on pull request events.
- Sensitive or authenticated audits should default to non-public artifact behavior unless explicitly overridden.
- Checkout steps should disable credential persistence when a workflow only needs
  read access.

## Setup Invariants

These invariants should remain aligned across repo-owned workflows unless a workflow documents why it differs:

- Node version: `24`
- Node engine preflight: `npm run engines:check` before dependency or browser
  installation
- Dependency install command: `npm ci --ignore-scripts`
- Browser-based checks prefer the hosted runner Chrome executable resolved by
  `scripts/ci/resolve-chrome-path.mjs`; Playwright browser install remains a
  fallback with `npx playwright install --with-deps --only-shell chromium` on
  Linux and `npx playwright install --only-shell chromium` on macOS/Windows
- Release-prep validation through `npm run release:dry-run` includes
  `npm run validate:full`, `npm run contracts:check`, package smoke, Action
  smoke, and Python smoke. Runtime dependency audit remains covered by
  `validate:full`; do not duplicate it in the release dry-run unless that
  script stops enforcing `npm run security:audit`.

## Maintenance Expectations

- When updating a pinned GitHub Action, bump both the SHA and the human-readable version comment in the same change.
- Workflow safety rules should be backed by automated checks where practical so regressions fail quickly in CI.
