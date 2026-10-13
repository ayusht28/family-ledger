// Bottom sheets and confirm dialogs.
// They are kept on a stack so the Android back button closes the top one
// instead of exiting the app.

import { createElement } from "../dom.js";

const openOverlayClosers = [];

/**
 * Opens a bottom sheet containing `contentElement`.
 * Returns a function that closes it.
 */
export function openBottomSheet(contentElement, { title, onClose } = {}) {
  const sheet = createElement("div", { className: "bottom-sheet", attributes: { role: "dialog", "aria-modal": "true", "aria-label": title } }, [
    createElement("div", { className: "sheet-handle" }),
    title ? createElement("h2", { className: "sheet-title", text: title }) : null,
    contentElement,
  ]);
  const backdrop = createElement("div", { className: "overlay-backdrop" }, [sheet]);

  function closeSheet() {
    const stackIndex = openOverlayClosers.indexOf(closeSheet);
    if (stackIndex !== -1) openOverlayClosers.splice(stackIndex, 1);
    backdrop.classList.remove("is-open");
    if (onClose) onClose();
    // Wait for the slide-down animation before removing from the page.
    setTimeout(() => backdrop.remove(), 220);
  }

  // Tapping the dimmed area outside the sheet closes it, like every phone app.
  backdrop.addEventListener("click", (clickEvent) => {
    if (clickEvent.target === backdrop) closeSheet();
  });

  document.body.append(backdrop);
  requestAnimationFrame(() => backdrop.classList.add("is-open"));
  openOverlayClosers.push(closeSheet);
  return closeSheet;
}

/** Promise-based "Are you sure?" that looks like the rest of the app (not a raw system dialog). */
export function askToConfirm({ message, confirmLabel = "Yes", isDestructive = false }) {
  return new Promise((resolve) => {
    let closeSheet = null;
    // Resolve first: closing the sheet also fires onClose (resolve(false)),
    // and a promise only keeps its first answer.
    const finish = (answer) => {
      resolve(answer);
      closeSheet();
    };
    const content = createElement("div", { className: "confirm-content" }, [
      createElement("p", { className: "confirm-message", text: message }),
      createElement("div", { className: "button-row" }, [
        createElement("button", { className: "secondary-button", text: "Cancel", onClick: () => finish(false) }),
        createElement("button", {
          className: isDestructive ? "danger-button" : "primary-button",
          text: confirmLabel,
          onClick: () => finish(true),
        }),
      ]),
    ]);
    // Back button or tapping outside counts as "Cancel".
    closeSheet = openBottomSheet(content, { onClose: () => resolve(false) });
  });
}

/** Closes the most recently opened overlay. Returns true if there was one. */
export function closeTopmostOverlay() {
  const closeTopmost = openOverlayClosers[openOverlayClosers.length - 1];
  if (!closeTopmost) return false;
  closeTopmost();
  return true;
}
