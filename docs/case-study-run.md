# Run the fixture audit

The fixture in `tests/fixtures/site` exercises navigation, screenshots, and accessibility on a local server. Its default config skips Lighthouse and visual comparison.

From a [source checkout](../CONTRIBUTING.md#set-up-a-source-checkout), run:

```bash
npm run case-study:fixture
```

Open `artifacts/case-study/fixture/artifacts/report.html`. Expect a passing navigation check, a captured homepage, and zero accessibility violations. The same directory contains `summary.v2.json`, `action-plan.md`, and the JSON and Markdown PR Risk Ledger.

The command also writes `artifacts/case-study/fixture/fixture-provenance.json` with the config, runtime, command, and output paths. To save a separate run:

```bash
npm run case-study:fixture -- --out-dir artifacts/fixture-review
```

For a before-and-after comparison, use the [case study protocol](case-study/public-oss-repro.md).
