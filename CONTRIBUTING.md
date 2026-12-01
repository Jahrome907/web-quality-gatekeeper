# Contributing

Thanks for contributing to Web Quality Gatekeeper. Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through the private channel in [SECURITY.md](SECURITY.md), not a public issue.

## Set up a source checkout

```bash
npm run engines:check
npm ci
npx playwright install chromium
npm run build
```

On Linux hosts that need browser system dependencies, use `npx playwright install --with-deps chromium`.

Run the audit against the included fixture and open `artifacts/case-study/fixture/artifacts/report.html`.

```bash
npm run case-study:fixture
```

## Choose the narrowest validation

For most code changes:

```bash
npm run check
npm run contracts:check
```

For docs and examples:

Run `npm run docs:sample` after changing the report layout to rebuild the public example and its screenshot from the recorded fixture.

```bash
npx prettier --check README.md CONTRIBUTING.md "docs/**/*.md"
npx vitest run tests/maintainer.docs.test.ts tests/docs.proof.test.ts
```

Use the relevant smoke check when a change crosses a distribution boundary:

- `npm run smoke:action` for `action.yml` or consumer Action behavior
- `npm run smoke:pack` for packaged files or CLI installation
- `npm run python:smoke` for the optional Python analytics bundle
- `npm run release:dry-run` for release preparation

`npm run validate:full` is the comprehensive engine, lint, type, build, test, and dependency-audit gate. Do not treat a skipped optional smoke as release evidence.

The [architecture map](docs/engineering/ARCHITECTURE_MAP.md) identifies subsystem ownership. The [testing matrix](docs/testing-matrix.md) maps behavior to its narrowest reliable test layer. Summary and PR Risk Ledger changes must stay aligned with their schemas and contract docs through `npm run contracts:check`.

## Change expectations

- Keep changes scoped and follow existing patterns.
- Add the narrowest regression test for behavior changes.
- Keep public examples aligned with the Action, CLI, and emitted artifacts.
- Never commit credentials, private URLs, authenticated screenshots, or reports from internal sites.
- Preserve compatibility for documented CLI flags, Action inputs/outputs, and JSON contracts unless the change includes an explicit migration.
- Use conventional commit subjects that describe the project change.

Workflow and release-sensitive changes must preserve the rules in [the workflow safety policy](docs/engineering/WORKFLOW_SAFETY_POLICY.md), including immutable Action pins, least-privilege permissions, sensitive-output controls, and stable-tag guards.

## Pull requests

Use a short-lived branch based on `main`, or `release/5.x` for a v5 backport. Keep `main`
releasable; do not combine unrelated features in a long-lived development branch.
When a change depends on an unmerged PR, branch from that PR and name the dependency
in the description. After its parent merges, rebase the dependent changes onto
`main`, retarget the PR, and rerun its checks before merging. Delete merged topic
branches once their work is preserved.

Describe the problem, the chosen change, and the validation performed. Include screenshots or report excerpts when user-visible output changes, and identify known limitations or follow-up work. Use the [pull request template](.github/pull_request_template.md) to record the checks relevant to the change.

New pull requests automatically keep `Jahrome907` assigned and add an existing label
when the conventional title identifies its work: `fix` for `bug`, `feat` for
`enhancement`, `docs` for `documentation`, `ci` for `github_actions`, and `deps` or
`dependencies` for `dependencies`. The automation only adds metadata. It preserves
manual labels and assignees. An unfamiliar title receives `needs-triage`; after
classifying it, a maintainer removes that fallback label and applies the relevant
existing label.

## Deployments and releases

Merging code and publishing it are separate decisions. Once the intended `main`
commit has passed CI and deployment is approved, run **Deploy Pages** manually
from `main` (or `gh workflow run pages.yml --ref main`). The workflow refuses to
deploy other branches. A merge alone does not deploy the documentation site.

Keep **Settings → Pages → Build and deployment → Source** set to **GitHub Actions**.
The **Deploy from a branch** setting bypasses this workflow and publishes on pushes.

Prepare a version and changelog only after the included PRs are reviewed and
integrated. Run `npm run release:dry-run` on that candidate, then publish the exact
validated commit through the existing tag/Release and npm workflows. Do not use a
release or deployment as a substitute for candidate validation.

Target v5 security backports at `release/5.x`. It uses the same required checks
as `main`. Sign the current tip of the matching branch. A v5 patch updates the
`v5` Action tag. Once v6 is the latest stable version, subsequent v5 patches
publish on npm under `maintenance-v5` and keep v6 as the default on GitHub and npm.

Create version tags with `git tag -s`, using a GPG or SSH signing key registered
with your GitHub account. For the approved version and commit:

```sh
git tag -s "v$VERSION" "$COMMIT" -m "Release $VERSION"
git verify-tag "v$VERSION"
git push origin "refs/tags/v$VERSION"
```

Both publication workflows require GitHub to verify the annotated tag's signature.
A signed commit alone is insufficient. API errors or unverified tags stop publication;
do not bypass the gate or rewrite a published tag. After the GitHub Release succeeds,
dispatch **NPM Publish** from `main` for that same tag. No signing key belongs in CI.
