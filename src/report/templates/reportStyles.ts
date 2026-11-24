export const reportStyles = `
:root {
  color-scheme: light;
  --paper: #fff;
  --ink: #191a1d;
  --muted: #565b64;
  --wash: #f3f4f6;
  --surface: #fff;
  --link: #1c56a2;
  --good: #216041;
  --warn: #815000;
  --bad: #af312d;
  --mono: ui-monospace, "SFMono-Regular", Consolas, monospace;
  font:
    100%/1.5 -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    Arial,
    sans-serif;
  color: var(--ink);
  background: var(--paper);
  scroll-behavior: smooth;
  scroll-padding-top: 75px;
}
[data-theme="dark"] {
  color-scheme: dark;
  --paper: #18191b;
  --ink: #f0f0f1;
  --muted: #adb1b9;
  --wash: #222427;
  --surface: #282a2d;
  --link: #9dc1fa;
  --good: #90d1a7;
  --warn: #f0c984;
  --bad: #f6aba9;
}
*,
*::before,
*::after {
  box-sizing: border-box;
}
body,
h1,
h2,
h3,
p,
ul,
figure {
  margin: 0;
}
body {
  overflow-wrap: anywhere;
}
a {
  color: var(--link);
  text-underline-offset: 0.19em;
}
button,
summary {
  font: inherit;
  color: inherit;
  cursor: pointer;
}
button {
  border: 0;
  background: transparent;
}
:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 3px;
}
[hidden],
[data-report-view="simple"] [data-view-section="detailed"],
[data-report-view="simple"] [data-view-nav="detailed"] {
  display: none !important;
}
.skip {
  position: fixed;
  top: 7px;
  left: 12px;
  transform: translateY(-160%);
  z-index: 10;
  color: #111;
  background: #fff;
  padding: 7px 12px;
  border-radius: 6px;
}
.skip:focus {
  transform: none;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.report-bar {
  position: sticky;
  top: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 54px;
  padding: 0 clamp(15px, 2.5vw, 46px);
  background: #101113;
  color: #fff;
  transition:
    background-color 220ms ease,
    color 200ms ease,
    box-shadow 220ms ease;
}
.report-bar[data-scrolled] {
  background: rgba(255, 255, 255, 0.94);
  color: #191a1d;
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.1);
  backdrop-filter: blur(16px) saturate(125%);
}
.report-bar :focus-visible {
  outline-color: currentColor;
}
.brand,
.report-actions,
.visual-meta {
  display: flex;
  align-items: center;
}
.brand {
  gap: 10px;
  font-size: 0.96rem;
  font-weight: 600;
  letter-spacing: -0.025em;
  text-decoration: none;
  color: inherit;
}
.gate-mark {
  width: 19px;
  height: 19px;
  border: 1.65px solid currentColor;
  border-radius: 5px;
  position: relative;
  flex: none;
}
.gate-mark::after {
  content: "";
  position: absolute;
  left: 4px;
  top: 4px;
  width: 9px;
  height: 6px;
  border-left: 1.8px solid;
  border-bottom: 1.8px solid;
  transform: rotate(-45deg);
}
.report-actions {
  gap: 8px;
  font-size: 0.86rem;
}
.report-actions > button,
.menu > summary,
.menu-panel button,
.view-toggle {
  padding: 7px 11px;
  border-radius: 7px;
  transition:
    background-color 0.16s ease,
    transform 0.16s ease;
}
.report-actions > button:hover,
.menu > summary:hover {
  background: rgba(150, 150, 150, 0.18);
}
button:active,
.menu > summary:active {
  transform: translateY(1px);
}
.menu {
  position: relative;
}
.menu > summary {
  list-style: none;
}
.menu > summary::-webkit-details-marker {
  display: none;
}
.menu > summary::after {
  content: "";
  display: inline-block;
  width: 6px;
  height: 6px;
  border-bottom: 1.5px solid;
  border-right: 1.5px solid;
  transform: translateY(-2px) rotate(45deg);
  margin-left: 7px;
}
.menu-panel {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  min-width: 162px;
  background: var(--surface);
  color: var(--ink);
  border-radius: 10px;
  padding: 5px;
  box-shadow: 0 8px 30px #0003;
}
.menu-panel button {
  display: block;
  width: 100%;
  text-align: left;
}
.menu-panel button:hover,
.view-toggle:hover,
.score-button:hover {
  background: var(--wash);
}
#mobile-sections {
  display: none;
}
.report-layout {
  display: grid;
  grid-template-columns: clamp(170px, 16vw, 240px) minmax(0, 1fr);
  min-height: calc(100vh - 54px);
}
#report-sections {
  position: sticky;
  top: 54px;
  align-self: start;
  height: calc(100vh - 54px);
  overflow: auto;
  background: var(--wash);
  padding: 30px clamp(12px, 1.8vw, 34px);
  font-size: 0.88rem;
}
#report-sections h2 {
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0;
  color: var(--muted);
  margin: 0 0 10px 9px;
}
#report-sections ul {
  padding: 0;
  list-style: none;
}
.jump-nav-link {
  display: block;
  padding: 6px 9px;
  color: var(--muted);
  text-decoration: none;
  border-radius: 6px;
  transition:
    background-color 0.16s ease,
    color 0.16s ease;
}
.jump-nav-link:hover,
.jump-nav-link[aria-current] {
  color: var(--ink);
  background: var(--paper);
}
.jump-nav-link[aria-current] {
  font-weight: 600;
}
.view-toggle-group {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 24px;
}
.view-toggle {
  font-size: 0.79rem;
  color: var(--muted);
  padding: 5px 7px;
}
.view-toggle[aria-pressed="true"] {
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 1px 3px #0002;
}
main {
  min-width: 0;
  padding: clamp(25px, 3vw, 48px) clamp(20px, 4vw, 82px) 70px;
}
h1 {
  font-size: clamp(1.35rem, 2.5vw, 2rem);
  font-weight: 550;
  line-height: 1.24;
  letter-spacing: -0.025em;
}
h2 {
  font-size: 1.14rem;
  font-weight: 610;
  letter-spacing: -0.015em;
  line-height: 1.35;
}
h3 {
  font-size: 1rem;
  font-weight: 600;
}
.run-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 18px;
  margin: 7px 0 27px;
  color: var(--muted);
  font-size: 0.87rem;
}
.verdict,
.pill {
  font-weight: 600;
}
.verdict::before {
  content: "";
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin-right: 6px;
  background: currentColor;
}
.pass,
.good {
  color: var(--good);
}
.fail,
.bad,
.critical,
.serious,
.high {
  color: var(--bad);
}
.warn,
.needs-improvement,
.moderate,
.medium {
  color: var(--warn);
}
.skipped,
.unknown,
.muted,
.section-note,
.diagnostic-note,
.capture-path,
.opportunity-id,
.node-count {
  color: var(--muted);
}
.overview h2 {
  margin-bottom: 9px;
}
.section {
  min-width: 0;
  margin-top: 32px;
}
.section > :not(:first-child),
.gauge-detail,
.trend-insight-group {
  margin-top: 10px;
}
.measurements {
  display: grid;
  grid-template-columns: minmax(180px, 0.82fr) minmax(0, 1.6fr);
  gap: clamp(20px, 3vw, 60px);
}
.score-list .grade,
.score-list thead th:last-child {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.score-button {
  color: var(--link);
  border-radius: 5px;
  text-align: left;
  padding: 2px 4px;
  margin-left: -4px;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 0.18em;
  transition: text-decoration-color 0.15s;
}
.score-button:hover,
.score-button[aria-expanded="true"] {
  text-decoration-color: currentColor;
}
.capture-path,
.opportunity-id,
.node-count,
.rule-id,
.capture-url,
.node-target,
.diagnostic-note,
.resource-legend {
  font: 0.79rem/1.5 var(--mono);
}
.gauge-detail,
.violation-content {
  background: var(--wash);
  padding: 14px 16px;
  border-radius: 8px;
}
ul {
  padding-left: 1.2em;
  list-style: square;
}
.breakdown-list,
.node-list {
  margin-top: 8px;
}
.breakdown-list li + li,
.node-list li + li {
  margin-top: 4px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}
th,
td {
  text-align: left;
  vertical-align: top;
  padding: 7px 10px;

  font-variant-numeric: tabular-nums;
}
th {
  font-weight: 550;
}
th:first-child,
td:first-child {
  padding-left: 9px;
}
thead th {
  color: var(--muted);
  font-size: 0.8rem;
}
.table-scroll {
  overflow-x: auto;
}
.timings td:nth-child(2),
.timings td:nth-child(3) {
  font-family: var(--mono);
}
.timings {
  overflow-wrap: normal;
}
.timings :is(th, td):last-child {
  text-align: right;
}
.metric-abbr {
  display: none;
}
.score-button,
.zoom-trigger {
  -webkit-appearance: none;
}
.capture-gallery,
.visual-grid,
.diagnostic-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.capture-gallery {
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
}
.capture-card {
  min-width: 0;
}
.zoom-trigger {
  display: block;
  width: 100%;
  padding: 0;
  cursor: zoom-in;
  overflow: hidden;
  border: 0;
  border-radius: 9px;
}
.zoom-trigger img {
  display: block;
  width: 100%;
  height: auto;
  max-height: 250px;
  object-fit: contain;
  object-position: center top;
  background: var(--wash);
}
.capture-meta,
figcaption {
  margin-top: 8px;
}
.comparison-preview {
  margin-block: 12px;
}
.comparison-preview wqg-compare {
  max-width: 850px;
  margin-top: 12px;
}
.visual-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.visual-card + .visual-card,
.violation-item + .violation-item {
  margin-top: 12px;
}
.visual-card header,
.visual-meta {
  display: flex;
  gap: 12px;
  align-items: baseline;
}
.visual-grid,
.visual-ratio,
.violation-content p + p,
.violation-help,
.violation-tags {
  margin-top: 10px;
}
.image-fallback {
  background: var(--wash);
  padding: 20px;
  color: var(--muted);
}
.violation-item summary,
.gallery-expander summary {
  cursor: pointer;
  padding: 8px 0;
}
.violation-item summary > * + *,
.violation-content .impact-badge {
  margin-left: 8px;
}
.rule-id {
  font-weight: 600;
}
.impact-badge,
.tag,
.visual-meta {
  font-size: 0.8rem;
}
.tag {
  margin-right: 8px;
}
.resource-stack,
.resource-segment {
  height: 9px;
}
.resource-stack,
.resource-legend,
.resource-legend-item {
  display: flex;
  align-items: center;
}
.resource-legend {
  flex-wrap: wrap;
  gap: 6px 14px;
}
.resource-legend-item {
  gap: 5px;
}
.resource-legend-swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
}
.resource-segment {
  display: block;
}
.resource-segment.js,
.resource-legend-swatch.js {
  background: #377857;
}
.resource-segment.css,
.resource-legend-swatch.css {
  background: #5080a7;
}
.resource-segment.image,
.resource-legend-swatch.image {
  background: #a67e41;
}
.resource-segment.font,
.resource-legend-swatch.font {
  background: #87698d;
}
.resource-segment.other,
.resource-legend-swatch.other {
  background: #7e8783;
}
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 5;
  display: grid;
  place-items: center;
  padding: 18px;
}
.lightbox-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(12, 17, 13, 0.82);
}
.lightbox-dialog {
  position: relative;
  width: min(100%, 980px);
  max-height: 94vh;
  overflow: auto;
  background: var(--surface);
  padding: 20px;
}
#shortcuts-overlay .lightbox-dialog {
  max-width: 420px;
}
.lightbox-image {
  display: block;
  max-width: 100%;
  max-height: 74vh;
  margin: 0 auto;
  object-fit: contain;
}
.lightbox-close {
  display: block;
  margin: 0 0 12px auto;
  text-decoration: underline;
}
.lightbox-caption {
  margin-top: 10px;
  font-size: 0.88rem;
}

thead {
  background: var(--wash);
}
thead th:first-child {
  border-radius: 6px 0 0 6px;
}
thead th:last-child {
  border-radius: 0 6px 6px 0;
}
tbody tr:hover {
  background: color-mix(in srgb, var(--wash) 58%, transparent);
}
.zoom-trigger img {
  transition:
    opacity 0.18s ease,
    transform 0.24s ease;
}
.zoom-trigger:hover img {
  opacity: 0.92;
  transform: scale(1.012);
}
.lightbox-dialog {
  border-radius: 12px;
}
@media (max-width: 1080px) {
  .measurements {
    grid-template-columns: minmax(145px, 0.75fr) minmax(0, 1.5fr);
    gap: 22px;
  }
  .timings .metric-name {
    display: none;
  }
  .timings .metric-abbr {
    display: inline;
    text-decoration: none;
  }
}
@media (max-width: 760px) {
  .report-bar {
    padding-inline: 16px;
  }
  .report-layout {
    display: block;
  }
  #mobile-sections {
    display: block;
  }
  #report-sections {
    display: none;
    position: fixed;
    z-index: 3;
    top: 60px;
    left: 12px;
    width: min(265px, calc(100vw - 24px));
    height: auto;
    max-height: calc(100dvh - 78px);
    padding: 14px;
    background: var(--surface);
    border-radius: 12px;
    box-shadow: 0 8px 32px #0003;
  }
  #report-sections[data-open] {
    display: block;
  }
  main {
    padding: 24px 18px 64px;
  }
  .section {
    margin-top: 26px;
  }
  .visual-grid,
  .diagnostic-grid {
    grid-template-columns: 1fr;
  }
  .table-scroll table {
    min-width: 540px;
  }
}
@media (max-width: 580px) {
  .measurements {
    grid-template-columns: 1fr;
    gap: 0;
  }
  .report-bar {
    gap: 8px;
  }
  .brand {
    font-size: 0.85rem;
    gap: 6px;
  }
  .report-actions {
    gap: 0;
    font-size: 0.8rem;
  }
  .report-actions > button,
  .menu > summary {
    padding: 7px 6px;
  }
  .checks td:last-child {
    font-size: 0.8rem;
  }
  .checks th,
  .checks td,
  .timings th,
  .timings td {
    padding-inline: 6px;
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    scroll-behavior: auto !important;
    transition: none !important;
    animation: none !important;
  }
}
@media (prefers-reduced-transparency: reduce) {
  .report-bar[data-scrolled] {
    background: #fff;
    backdrop-filter: none;
  }
}
@media print {
  :root,
  [data-theme="dark"] {
    color-scheme: light;
    --paper: white;
    --ink: black;
    --muted: #444;
    --wash: #f0f0f0;
    --good: #216041;
    --bad: #af312d;
  }
  .report-layout {
    display: block;
  }
  main {
    padding: 0;
  }
  .report-bar {
    position: static;
    padding: 0;
    background: white;
    color: black;
  }
  #report-sections,
  .report-actions,
  .lightbox,
  .skip {
    display: none !important;
  }
  tr {
    break-inside: avoid;
  }
}
`;
