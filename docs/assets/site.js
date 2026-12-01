/* global document, window, navigator, clearTimeout, setTimeout */
const masthead = document.querySelector(".masthead");
const updateHeader = () => masthead.toggleAttribute("data-scrolled", window.scrollY > 12);
updateHeader();
window.addEventListener("scroll", updateHeader, { passive: true });

const copy = document.querySelector("[data-copy]");
if (copy && navigator.clipboard) {
  const command = document.getElementById(copy.dataset.copy);
  let reset;
  copy.hidden = false;
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(command.textContent);
      copy.textContent = "Copied";
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(command);
      copy.textContent = "Selected";
    }
    clearTimeout(reset);
    reset = setTimeout(() => {
      copy.textContent = "Copy";
    }, 1800);
  });
}
