const comparisonStyles = `
:host {
  display: block;
  color: inherit;
  font:
    14px/1.4 -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    Arial,
    sans-serif;
}
[hidden] {
  display: none !important;
}
.stage {
  position: relative;
  display: grid;
  align-items: start;
  overflow: hidden;
  isolation: isolate;
  max-height: min(64vh, 540px);
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 0 0 1px #24283418;
}
.layer {
  grid-area: 1 / 1;
  min-width: 0;
}
.before {
  z-index: 1;
  clip-path: inset(0 calc(100% - var(--split)) 0 0);
}
.diff {
  z-index: 2;
  pointer-events: none;
}
::slotted(img) {
  display: block;
  width: 100%;
  height: auto;
}
input {
  grid-area: 1/1;
  position: absolute;
  inset: 0;
  z-index: 4;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: ew-resize;
  touch-action: pan-y;
}
.stage:focus-within {
  outline: 2px solid #2465ba;
  outline-offset: 4px;
}
.line {
  position: absolute;
  left: var(--split);
  inset-block: 0;
  z-index: 3;
  width: 1px;
  background: #222b3ad9;
  pointer-events: none;
}
.grip {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 29px;
  height: 36px;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  background: #fffffff2;
  border-radius: 13px;
  box-shadow: 0 1px 7px #18212d40;
  backdrop-filter: blur(8px);
  transition:
    box-shadow 0.18s,
    background-color 0.18s;
}
.grip::before,
.grip::after {
  content: "";
  width: 5px;
  height: 5px;
  border-top: 1.5px solid #344153;
  border-right: 1.5px solid #344153;
}
.grip::before {
  transform: rotate(-135deg);
}
.grip::after {
  transform: rotate(45deg);
}
.stage:hover .grip,
.stage:focus-within .grip {
  background: white;
  box-shadow: 0 1px 10px #18212d66;
}
.labels {
  display: flex;
  justify-content: space-between;
  color: inherit;
  font-size: 0.82em;
  margin-bottom: 8px;
  font-weight: 550;
}
button {
  margin-top: 10px;
  border: 0;
  border-radius: 7px;
  background: #e8ebef;
  color: #263548;
  padding: 6px 10px;
  font: inherit;
  font-size: 0.87em;
  cursor: pointer;
}
button[aria-pressed="true"] {
  background: #d9e7fa;
  color: #133e76;
}
button:focus-visible {
  outline: 2px solid #2465ba;
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .grip {
    transition: none;
  }
}
@media (prefers-reduced-transparency: reduce) {
  .grip {
    backdrop-filter: none;
    background: white;
  }
}
`;

export const comparisonScript = `
/* global HTMLElement, customElements */
if (!customElements.get("wqg-compare")) {
  customElements.define("wqg-compare", class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({mode: "open"});
      root.innerHTML = '<style>' + ${JSON.stringify(comparisonStyles)} + '</style>' +
        '<div class="labels" aria-hidden="true"><span>Baseline</span><span>Current</span></div>' +
        '<div class="stage"><div class="layer"><slot name="current"></slot></div>' +
        '<div class="layer before"><slot name="baseline"></slot></div>' +
        '<div class="layer diff" hidden><slot name="difference"></slot></div>' +
        '<span class="line" aria-hidden="true"><i class="grip"></i></span>' +
        '<input type="range" min="0" max="100" value="40" aria-label="Baseline image width"></div>' +
        '<button type="button" aria-pressed="false" hidden>Highlight changes</button>' +
        '<p role="status" hidden>One of the comparison images is unavailable.</p>';
      const range = root.querySelector("input");
      const stage = root.querySelector(".stage");
      const update = () => {
        stage.style.setProperty("--split", range.value + "%");
        range.setAttribute("aria-valuetext", range.value + "% baseline, " + (100 - range.value) + "% current");
      };
      range.addEventListener("input", update);
      update();
      const button = root.querySelector("button");
      const difference = this.querySelector('[slot="difference"]');
      if (difference) {
        button.hidden = false;
        button.addEventListener("click", () => {
          const next = button.getAttribute("aria-pressed") !== "true";
          button.setAttribute("aria-pressed", String(next));
          root.querySelector(".diff").hidden = !next;
        });
        const hideDifference = () => { button.hidden = true; root.querySelector(".diff").hidden = true; };
        difference.addEventListener("error", hideDifference);
        if (difference.complete && !difference.naturalWidth) hideDifference();
      }
      const unavailable = (img) => {
        stage.hidden = true;
        button.hidden = true;
        const notice = root.querySelector('[role="status"]');
        if (img.slot === "baseline" && this.dataset.baselineHelp) notice.textContent = this.dataset.baselineHelp;
        notice.hidden = false;
      };
      for (const img of this.querySelectorAll('img:not([slot="difference"])')) {
        img.addEventListener("error", () => unavailable(img));
        if (img.complete && !img.naturalWidth) unavailable(img);
      }
    }
  });
}
`;
