// A tiny helper for building DOM nodes without a framework.
//
// Why not innerHTML: chat messages and notes are typed by people, and building
// elements with textContent means a message like "<b>hi</b>" is shown as text,
// never run as HTML.

/**
 * createElement("button", { className: "chip", text: "Food", onClick: handler }, [childNodes])
 * - Keys starting with "on" become event listeners (onClick → "click").
 * - `text` sets textContent; `attributes` sets HTML attributes; anything else is set as a property.
 * - null/false children are skipped, so conditional children are easy.
 */
export function createElement(tagName, properties = {}, children = []) {
  const element = document.createElement(tagName);

  for (const [propertyName, propertyValue] of Object.entries(properties)) {
    if (propertyValue === undefined || propertyValue === null) continue;

    if (propertyName === "text") {
      element.textContent = propertyValue;
    } else if (propertyName === "attributes") {
      for (const [attributeName, attributeValue] of Object.entries(propertyValue)) {
        if (attributeValue !== undefined && attributeValue !== null && attributeValue !== false) {
          element.setAttribute(attributeName, attributeValue === true ? "" : String(attributeValue));
        }
      }
    } else if (propertyName.startsWith("on") && typeof propertyValue === "function") {
      element.addEventListener(propertyName.slice(2).toLowerCase(), propertyValue);
    } else {
      element[propertyName] = propertyValue;
    }
  }

  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }

  return element;
}

export function clearElement(element) {
  element.replaceChildren();
}

let activeToastTimer = null;

/**
 * Brief message at the bottom of the screen.
 * Optional `action` adds a button, e.g. { label: "Undo", onClick: undoHandler } —
 * far friendlier than "Are you sure?" dialogs for quick, reversible actions.
 */
export function showToast(message, tone = "neutral", action = null) {
  let toastElement = document.querySelector(".toast");
  if (!toastElement) {
    toastElement = createElement("div", { className: "toast", attributes: { role: "status", "aria-live": "polite" } });
    document.body.append(toastElement);
  }

  const children = [createElement("span", { text: message })];
  if (action) {
    children.push(
      createElement("button", {
        className: "toast-action",
        text: action.label,
        onClick: () => {
          toastElement.classList.remove("is-visible");
          action.onClick();
        },
      }),
    );
  }
  toastElement.replaceChildren(...children);
  toastElement.dataset.tone = tone;
  toastElement.classList.add("is-visible");

  clearTimeout(activeToastTimer);
  // Give people longer when there's a button to reach for.
  activeToastTimer = setTimeout(() => toastElement.classList.remove("is-visible"), action ? 5000 : 2800);
}

/** Turns Firebase's technical errors into something a parent can understand. */
export function friendlyErrorMessage(error) {
  const errorCode = error?.code || "";
  if (errorCode.includes("unavailable") || errorCode.includes("network")) return "No internet right now. It will sync when you're back online.";
  if (errorCode.includes("permission-denied")) return "This phone isn't allowed to do that. Try rejoining the family.";
  if (errorCode.includes("operation-not-allowed")) return "Anonymous sign-in is off in Firebase. Turn it on in the console (see SETUP.md).";
  return error?.message || "Something went wrong. Please try again.";
}
