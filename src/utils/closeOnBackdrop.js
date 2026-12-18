// Click on the dark area outside any popup = press that popup's own Close / X / Cancel button.
// One listener for every popup (they all use a "fixed inset-0 ... bg-backdrop" overlay), so each popup
// still closes through its own code. Left alone when:
//  - the overlay already has its own onClick (it closes itself),
//  - something was typed or ticked in the popup and not saved yet (a stray click must not lose a
//    half-filled form or payment); pressing a Save/Submit/... button in it clears that,
//  - no clear close button is found.

const isBackdrop = (el) =>
  el instanceof HTMLElement && el.classList.contains("fixed") && el.classList.contains("inset-0")
  && el.classList.contains("bg-backdrop");

const hasOwnClick = (el) => {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  return Boolean(key && el[key] && el[key].onClick);
};

const overlayOf = (el) => (el instanceof Element ? el.closest(".fixed.inset-0.bg-backdrop") : null);

// Popups where the user typed/ticked something not yet saved. (React keeps defaultValue equal to value,
// so the fields themselves cannot tell; we watch the input events instead.)
const unsaved = new WeakSet();
const isSearch = (i) => /search/i.test(`${i.type} ${i.placeholder} ${i.id}`); // search boxes hold no work
const SAVE_WORDS = /\b(save|submit|update|create|confirm|approve|send|record|pay)\b/i; // not "add": "+ Add dish" only adds a row

const findCloseButton = (popup) => {
  const label = (b) => `${b.title || ""} ${b.getAttribute("aria-label") || ""}`.trim().toLowerCase();
  // A button whose hover text says something else is an action, e.g. POS "Cancel" on a KOT item
  // (title "Added by mistake ... Manager's code") - never press those.
  const buttons = [...popup.querySelectorAll("button:not([disabled])")]
    .filter((b) => !label(b) || /^(close|cancel)\b/.test(label(b)));
  const text = (b) => b.textContent.trim().toLowerCase();
  return buttons.find((b) => /^(close|cancel)\b/.test(label(b)))
    || buttons.find((b) => ["×", "✕", "x"].includes(text(b)))
    || buttons.find((b) => text(b) === "close")
    || buttons.find((b) => text(b) === "cancel")
    // the usual ✕ icon button: no text, only an svg, in the popup's header corner
    || buttons.find((b) => text(b) === "" && b.querySelector("svg.lucide-x, svg[class*='lucide-x']"));
};

export function closePopupsOnBackdropClick() {
  let downOn = null; // must press AND release on the backdrop (not a text drag that ends outside)
  document.addEventListener("mousedown", (e) => { downOn = e.target; }, true);
  document.addEventListener("input", (e) => {
    const overlay = overlayOf(e.target);
    if (overlay && !isSearch(e.target)) unsaved.add(overlay);
  }, true);
  document.addEventListener("click", (e) => {
    const pressed = e.target instanceof Element ? e.target.closest("button") : null;
    if (pressed && SAVE_WORDS.test(pressed.textContent)) unsaved.delete(overlayOf(pressed));
    const overlay = e.target;
    if (overlay !== downOn || !isBackdrop(overlay) || hasOwnClick(overlay) || unsaved.has(overlay)) return;
    const button = findCloseButton(overlay);
    if (button) button.click();
  });
}
