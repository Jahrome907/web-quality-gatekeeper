# Pages preview baseline

This image covers the documentation page at `http://127.0.0.1:4173/` with
`configs/docs-preview.ci.json`: 1280 x 720 viewport, light theme, full-page capture.

Captured on Ubuntu with system Chrome from source
`71d4be03346ee0cf0e9b2d061443fe3fc7bccb2a` in
[run 34803745916](https://github.com/Jahrome907/web-quality-gatekeeper/actions/runs/34803745916).
The old, current, and diff images were reviewed: differences match the v5 examples,
migration copy, and 24px text reflow; layout and image loading remain intact. The checksum identifies
the unmodified CI capture.

When an intentional change fails the PR's visual check, download `docs-baseline-review`
from the Quality Gate run. CI renders the committed public page offline and compares
its PNG byte for byte with the audit screenshot. Only the public render is uploaded.
Compare it with `home.png`, review the differences, then update the image, manifest
checksum, and capture reference together. Use the Ubuntu capture throughout.
