export const reportStyles = `
:root {
  color-scheme: light;
  --paper: #fafaf7;
  --ink: #202520;
  --muted: #525c54;
  --line: #cbd0c8;
  --wash: #eef0ea;
  --surface: #ffffff;
  --good: #245a40;
  --warn: #784700;
  --bad: #a2322d;
  --mono: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
  font:
    100%/1.5 system-ui,
    -apple-system,
    "Segoe UI",
    sans-serif;
  color: var(--ink);
  background: var(--paper);
}
[data-theme="dark"] {
  color-scheme: dark;
  --paper: #191c1a;
  --ink: #f2f2e9;
  --muted: #b5bcb3;
  --line: #424943;
  --wash: #272d29;
  --surface: #202421;
  --good: #a5d2b3;
  --warn: #edc683;
  --bad: #f2aaa2;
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
dl,
dd,
figure {
  margin: 0;
}
body {
  overflow-wrap: anywhere;
}
a {
  color: currentColor;
  text-underline-offset: 0.2em;
}
button,
summary {
  font: inherit;
  color: inherit;
  cursor: pointer;
}
button {
  background: transparent;
  border: 0;
}
:focus-visible {
  outline: 2px solid var(--good);
  outline-offset: 3px;
}
[hidden],
[data-report-view="simple"] [data-view-section="detailed"],
[data-report-view="simple"] [data-view-nav="detailed"] {
  display: none !important;
}
.container {
  width: min(1112px, calc(100% - 64px));
  margin: 0 auto;
  padding-bottom: 64px;
}
.skip {
  position: fixed;
  top: 8px;
  left: 8px;
  transform: translateY(-160%);
  z-index: 8;
  background: var(--ink);
  color: var(--paper);
  padding: 8px 12px;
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
.report-bar,
.brand,
.report-actions,
.view-toggle-group,
.section-heading,
.visual-meta {
  display: flex;
  align-items: center;
}
.report-bar {
  position: relative;
  z-index: 2;
  min-height: 70px;
  gap: 20px;
  justify-content: space-between;
  border-bottom: 1px solid var(--ink);
}
.brand {
  gap: 14px;
}
.wordmark {
  font-size: 1.55rem;
  font-weight: 720;
  letter-spacing: -0.06em;
}
.brand-label {
  border-left: 1px solid var(--line);
  padding-left: 14px;
  font-size: 0.88rem;
}
.report-actions {
  gap: 16px;
  font-size: 0.84rem;
}
.view-toggle-group {
  gap: 2px;
  border: 1px solid var(--line);
  padding: 2px;
}
.view-toggle {
  padding: 5px 10px;
}
.view-toggle[aria-pressed="true"] {
  background: var(--ink);
  color: var(--paper);
}
.menu {
  position: relative;
}
.menu > summary {
  padding: 8px 2px;
}
.menu-panel {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 2;
  width: max-content;
  max-width: min(270px, 85vw);
  background: var(--surface);
  border: 1px solid var(--line);
  padding: 5px;
}
.menu-panel ul {
  list-style: none;
  padding: 0;
}
.menu-panel a,
.menu-panel button {
  display: block;
  width: 100%;
  text-align: left;
  text-decoration: none;
  padding: 7px 12px;
}
.menu-panel a:hover,
.menu-panel button:hover,
.view-toggle:hover:not([aria-pressed="true"]) {
  background: var(--wash);
}
.overview {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(220px, 0.8fr);
  gap: clamp(28px, 8vw, 110px);
  align-items: center;
  padding: clamp(28px, 4vw, 60px) 0;
}
h1 {
  font-size: clamp(2.5rem, 5.4vw, 4.4rem);
  line-height: 1.04;
  font-weight: 600;
  letter-spacing: -0.055em;
}
.target {
  font: 1rem/1.5 var(--mono);
  margin-top: 16px;
}
.run-meta,
.unit,
.muted,
.section-note,
.diagnostic-note,
.capture-path,
.opportunity-id,
.node-count {
  color: var(--muted);
}
.run-meta {
  margin-top: 6px;
  font-size: 0.88rem;
}
.checks {
  font-size: 0.9rem;
}
.checks div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 16px;
  padding: 7px 0;
  border-bottom: 1px solid var(--line);
}
.checks div:last-child {
  border-bottom: 0;
}
.pill,
.grade,
.vital-value,
.diagnostic-count {
  font-variant-numeric: tabular-nums;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font: 0.82rem/1.5 var(--mono);
}
.pill::before {
  content: "";
  width: 0.45em;
  height: 0.45em;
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
.unknown {
  color: var(--muted);
}
.section {
  padding: 28px 0;
  border-top: 1px solid var(--line);
  scroll-margin-top: 16px;
}
.section-heading {
  justify-content: space-between;
  gap: 16px;
}
h2 {
  font-size: clamp(1.25rem, 2.2vw, 1.65rem);
  letter-spacing: -0.035em;
  font-weight: 625;
  line-height: 1.25;
}
h3 {
  font-size: 1rem;
  font-weight: 620;
}
.section > :not(:first-child),
.gauge-detail,
.trend-insight-group {
  margin-top: 14px;
}
.unit,
.capture-path,
.opportunity-id,
.node-count,
.rule-id,
.capture-url,
.node-target,
.diagnostic-note,
.resource-legend,
.vital-value {
  font: 0.83rem/1.55 var(--mono);
}
.score-list {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: clamp(16px, 3vw, 40px);
}
.score-button {
  display: grid;
  grid-template-columns: 1fr auto;
  text-align: left;
  align-items: baseline;
  gap: 5px;
  width: 100%;
  padding: 4px 0;
}
.score-label {
  font-size: 0.9rem;
  color: var(--ink);
}
.score-affordance::after {
  content: "+";
  color: var(--muted);
  font: 1rem var(--mono);
}
.score-button[aria-expanded="true"] .score-affordance::after {
  content: "−";
}
.grade {
  grid-column: 1 / -1;
  font: 500 clamp(2.1rem, 4vw, 3.1rem)/1.12 var(--mono);
  letter-spacing: -0.07em;
  color: var(--ink);
}
.score-track {
  grid-column: 1 / -1;
  display: block;
  height: 3px;
  background: var(--line);
  margin-top: 6px;
}
.score-track i {
  display: block;
  height: 100%;
  background: currentColor;
}
.score-button:hover .score-label {
  text-decoration: underline;
}
.gauge-detail,
.violation-content {
  background: var(--wash);
  padding: 16px 20px;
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
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  font-variant-numeric: tabular-nums;
}
th {
  font-weight: 550;
}
th:first-child,
td:first-child {
  padding-left: 0;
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
  border: 1px solid var(--line);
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
@media (max-width: 680px) {
  .container {
    width: calc(100% - 32px);
  }
  .report-bar {
    flex-wrap: wrap;
    justify-content: flex-start;
    padding: 12px 0;
    gap: 8px 18px;
  }
  .report-actions {
    flex-wrap: wrap;
    gap: 10px;
  }
  .overview {
    grid-template-columns: 1fr;
    gap: 20px;
  }
  .score-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px 24px;
  }
  .section {
    padding: 22px 0;
  }
  .visual-grid,
  .diagnostic-grid {
    grid-template-columns: 1fr;
  }
  .table-scroll table {
    min-width: 560px;
  }
  th,
  td {
    padding: 6px 5px;
  }
}
@media (max-width: 480px) {
  .report-actions {
    width: 100%;
    justify-content: space-between;
    gap: 4px;
  }
  .view-toggle {
    padding-inline: 6px;
  }
  .metric-name {
    display: none;
  }
  .metric-abbr {
    display: inline;
    text-decoration: none;
  }
}
@media print {
  :root,
  [data-theme="dark"] {
    color-scheme: light;
    --paper: white;
    --ink: black;
    --muted: #444;
    --line: #aaa;
    --wash: #eee;
    --good: #245a40;
    --bad: #a2322d;
  }
  .container {
    width: 100%;
    padding: 0;
  }
  .report-actions,
  .lightbox,
  .skip {
    display: none !important;
  }
  .section,
  tr {
    break-inside: avoid;
  }
}
`;
