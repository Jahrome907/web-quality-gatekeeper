/* global HTMLElement, customElements */
if (!customElements.get("wqg-compare")) {
  customElements.define("wqg-compare", class extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({mode: "open"});
      root.innerHTML = '<style>' + "\n:host {\n  display: block;\n  color: inherit;\n  font:\n    14px/1.4 -apple-system,\n    BlinkMacSystemFont,\n    \"Segoe UI\",\n    Arial,\n    sans-serif;\n}\n[hidden] {\n  display: none !important;\n}\n.stage {\n  position: relative;\n  display: grid;\n  align-items: start;\n  overflow: hidden;\n  isolation: isolate;\n  max-height: min(64vh, 540px);\n  background: #fff;\n  border-radius: 10px;\n  box-shadow: 0 0 0 1px #24283418;\n}\n.layer {\n  grid-area: 1 / 1;\n  min-width: 0;\n}\n.before {\n  z-index: 1;\n  clip-path: inset(0 calc(100% - var(--split)) 0 0);\n}\n.diff {\n  z-index: 2;\n  pointer-events: none;\n}\n::slotted(img) {\n  display: block;\n  width: 100%;\n  height: auto;\n}\ninput {\n  grid-area: 1/1;\n  position: absolute;\n  inset: 0;\n  z-index: 4;\n  width: 100%;\n  height: 100%;\n  margin: 0;\n  opacity: 0;\n  cursor: ew-resize;\n  touch-action: pan-y;\n}\n.stage:focus-within {\n  outline: 2px solid #2465ba;\n  outline-offset: 4px;\n}\n.line {\n  position: absolute;\n  left: var(--split);\n  inset-block: 0;\n  z-index: 3;\n  width: 1px;\n  background: #222b3ad9;\n  pointer-events: none;\n}\n.grip {\n  position: absolute;\n  top: 50%;\n  left: 50%;\n  width: 29px;\n  height: 36px;\n  transform: translate(-50%, -50%);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  background: #fffffff2;\n  border-radius: 13px;\n  box-shadow: 0 1px 7px #18212d40;\n  backdrop-filter: blur(8px);\n  transition:\n    box-shadow 0.18s,\n    background-color 0.18s;\n}\n.grip::before,\n.grip::after {\n  content: \"\";\n  width: 5px;\n  height: 5px;\n  border-top: 1.5px solid #344153;\n  border-right: 1.5px solid #344153;\n}\n.grip::before {\n  transform: rotate(-135deg);\n}\n.grip::after {\n  transform: rotate(45deg);\n}\n.stage:hover .grip,\n.stage:focus-within .grip {\n  background: white;\n  box-shadow: 0 1px 10px #18212d66;\n}\n.labels {\n  display: flex;\n  justify-content: space-between;\n  color: inherit;\n  font-size: 0.82em;\n  margin-bottom: 8px;\n  font-weight: 550;\n}\nbutton {\n  margin-top: 10px;\n  border: 0;\n  border-radius: 7px;\n  background: #e8ebef;\n  color: #263548;\n  padding: 6px 10px;\n  font: inherit;\n  font-size: 0.87em;\n  cursor: pointer;\n}\nbutton[aria-pressed=\"true\"] {\n  background: #d9e7fa;\n  color: #133e76;\n}\nbutton:focus-visible {\n  outline: 2px solid #2465ba;\n  outline-offset: 2px;\n}\n@media (prefers-reduced-motion: reduce) {\n  .grip {\n    transition: none;\n  }\n}\n@media (prefers-reduced-transparency: reduce) {\n  .grip {\n    backdrop-filter: none;\n    background: white;\n  }\n}\n" + '</style>' +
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
