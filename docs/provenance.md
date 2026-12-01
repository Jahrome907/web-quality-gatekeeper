# Provenance

The fixture measurements, screenshots, and configuration in `docs/proof/` were recorded with version 3.2.4. The public HTML sample renders that summary with the current report template. Run `npm run docs:sample` to rebuild the HTML and its preview. The same command captures the release-check table from the local fixture twice, changing row padding from 10px to 3px for the interactive comparison on the project site.

To collect fresh measurements, follow the [fixture walkthrough](case-study-run.md). Its `fixture-provenance.json` records the config, runtime, command, and output files for that run.

## Verify release evidence

Open the [GitHub Release](https://github.com/Jahrome907/web-quality-gatekeeper/releases) for the version you use. Its `release-provenance.json` lists the tag, commit, package version, validation profile, and release files. Match those values to the signed tag and the tarball. The [SBOM guide](sbom.md) covers the dependency inventory.
