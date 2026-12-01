# Pages preview baseline

This image covers the documentation page at `http://127.0.0.1:4173/` with
`configs/docs-preview.ci.json`: 1280 x 720 viewport, light theme, full-page capture.

Captured on Ubuntu with system Chrome from
`c11583d14abcfdd7760663ee5038b46af7954563` in
[run 46706534789](https://github.com/Jahrome907/web-quality-gatekeeper/actions/runs/46706534789).
The reviewed image shows the install commands, screenshot comparison, setup examples,
and report preview.

When an intentional change fails the PR's visual check, download `docs-baseline-review`
from the Quality Gate run. CI renders the committed public page offline and compares
its PNG byte for byte with the audit screenshot. Only the public render is uploaded.
Compare it with `home.png`, review the differences, then update the image, manifest
checksum, and capture reference together. Use the Ubuntu capture throughout.
