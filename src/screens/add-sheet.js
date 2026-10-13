// The "Add" sheet: big amount, tap a category, tap Add. Three taps for a typical expense.
//
// Why a custom keypad instead of the phone keyboard: the system keyboard covers
// half the sheet, hides the categories, and on many Android phones shows letters
// first. Our own keypad is always the same, big, and right where the thumb is.

import { createElement, clearElement, showToast, friendlyErrorMessage } from "../dom.js";
import { addEntry } from "../data.js";
import { SPENDING_CATEGORIES, RECEIVED_CATEGORY } from "../categories.js";
import { formatRupees, todayDateKey, toDateKey, monthKeyToLabel } from "../format.js";
import { tapFeedback, successFeedback } from "../haptics.js";
import { openBottomSheet } from "./overlays.js";

const MAXIMUM_AMOUNT = 10_000_000; // matches the security rules; stops a fat-finger extra zero or two
const MAXIMUM_DIGITS_BEFORE_DECIMAL = 7;

export function openAddEntrySheet(appState) {
  // The form's whole state in one place.
  const formState = {
    type: "spent",
    typedAmount: "", // kept as the string the user typed, e.g. "250.5", so "250." can be shown mid-typing
    categoryId: null,
    note: "",
    dayChoice: "today", // "today" | "yesterday" | "pick"
    pickedDate: todayDateKey(),
  };

  const amountDisplay = createElement("div", { className: "amount-display" });
  const categoryGrid = createElement("div", { className: "category-grid" });
  const dayChips = createElement("div", { className: "day-chips" });
  const addButton = createElement("button", { className: "primary-button add-button" });
  const typeToggle = createElement("div", { className: "type-toggle" });

  const noteInput = createElement("input", {
    className: "note-input",
    attributes: { placeholder: "Add a note", maxlength: 80, autocapitalize: "sentences", enterkeyhint: "done" },
    onInput: () => {
      formState.note = noteInput.value;
    },
  });
  // Enter on the note just closes the keyboard so the keypad is visible again.
  noteInput.addEventListener("keydown", (keyEvent) => {
    if (keyEvent.key === "Enter") noteInput.blur();
  });

  // Hidden native date picker, opened by the "📅" chip.
  const datePicker = createElement("input", {
    type: "date",
    className: "hidden-date-input",
    attributes: { max: todayDateKey(), tabindex: -1, "aria-hidden": "true" },
    onChange: () => {
      if (!datePicker.value) return;
      formState.dayChoice = "pick";
      formState.pickedDate = datePicker.value;
      redraw();
    },
  });

  // ---------- Drawing ----------

  function chosenDateKey() {
    if (formState.dayChoice === "today") return todayDateKey();
    if (formState.dayChoice === "yesterday") {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      return toDateKey(yesterday);
    }
    return formState.pickedDate;
  }

  function drawAmount() {
    const hasAmount = formState.typedAmount !== "";
    amountDisplay.classList.toggle("is-empty", !hasAmount);
    // Indian digit grouping (1,25,000) while typing, but keep a trailing "." visible.
    const [wholePart, decimalPart] = formState.typedAmount.split(".");
    const groupedWhole = wholePart ? Number(wholePart).toLocaleString("en-IN") : "0";
    const shownText = decimalPart !== undefined ? `${groupedWhole}.${decimalPart}` : groupedWhole;
    amountDisplay.replaceChildren(createElement("span", { className: "amount-rupee", text: "₹" }), createElement("span", { text: shownText }));
  }

  function drawTypeToggle() {
    clearElement(typeToggle);
    for (const [typeId, label] of [
      ["spent", "Spent"],
      ["received", "Received"],
    ]) {
      typeToggle.append(
        createElement("button", {
          className: `toggle-option ${formState.type === typeId ? "is-selected" : ""}`,
          text: label,
          onClick: () => {
            tapFeedback();
            formState.type = typeId;
            redraw();
          },
        }),
      );
    }
  }

  function drawCategories() {
    clearElement(categoryGrid);
    // Money received doesn't need a category — hide the grid to keep it simple.
    categoryGrid.hidden = formState.type === "received";
    for (const category of SPENDING_CATEGORIES) {
      const isSelected = formState.categoryId === category.id;
      categoryGrid.append(
        createElement(
          "button",
          {
            className: `category-option ${isSelected ? "is-selected" : ""}`,
            style: `--category-color: ${category.color}`,
            onClick: () => {
              tapFeedback();
              formState.categoryId = category.id;
              redraw();
            },
          },
          [createElement("span", { className: "category-option-emoji", text: category.emoji }), createElement("span", { text: category.label })],
        ),
      );
    }
  }

  function drawDayChips() {
    clearElement(dayChips);
    const pickedLabel = formState.dayChoice === "pick" ? new Date(`${formState.pickedDate}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "📅";
    const chipDefinitions = [
      { id: "today", label: "Today" },
      { id: "yesterday", label: "Yesterday" },
      { id: "pick", label: pickedLabel },
    ];
    for (const chip of chipDefinitions) {
      dayChips.append(
        createElement("button", {
          className: `day-chip ${formState.dayChoice === chip.id ? "is-selected" : ""}`,
          text: chip.label,
          onClick: () => {
            tapFeedback();
            if (chip.id === "pick") {
              // showPicker() opens the native calendar directly where supported.
              if (typeof datePicker.showPicker === "function") datePicker.showPicker();
              else datePicker.click();
              return;
            }
            formState.dayChoice = chip.id;
            redraw();
          },
        }),
      );
    }
  }

  function drawAddButton() {
    const amount = Number(formState.typedAmount || 0);
    const needsCategory = formState.type === "spent" && !formState.categoryId;
    addButton.disabled = amount <= 0 || needsCategory;
    if (amount <= 0) addButton.textContent = "Enter amount";
    else if (needsCategory) addButton.textContent = "Pick a category";
    else addButton.textContent = `${formState.type === "received" ? "Add received" : "Add"} ${formatRupees(amount)}`;
  }

  function redraw() {
    drawAmount();
    drawTypeToggle();
    drawCategories();
    drawDayChips();
    drawAddButton();
  }

  // ---------- Keypad ----------

  function pressKey(key) {
    tapFeedback();
    let nextAmount = formState.typedAmount;
    if (key === "⌫") {
      nextAmount = nextAmount.slice(0, -1);
    } else if (key === ".") {
      if (!nextAmount.includes(".")) nextAmount = (nextAmount || "0") + ".";
    } else {
      const [wholePart, decimalPart] = nextAmount.split(".");
      if (decimalPart !== undefined && decimalPart.length >= 2) return; // paise: max 2 digits
      if (decimalPart === undefined && wholePart.length >= MAXIMUM_DIGITS_BEFORE_DECIMAL) return;
      nextAmount = nextAmount === "0" ? key : nextAmount + key; // no leading zeros
    }
    if (Number(nextAmount || 0) >= MAXIMUM_AMOUNT) return;
    formState.typedAmount = nextAmount;
    drawAmount();
    drawAddButton();
  }

  const keypad = createElement(
    "div",
    { className: "keypad" },
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map((key) =>
      createElement("button", {
        className: `key ${key === "⌫" ? "key-backspace" : ""}`,
        text: key,
        attributes: { "aria-label": key === "⌫" ? "Delete digit" : key },
        // pointerdown, not click: feels instant when tapping fast.
        onPointerdown: (pointerEvent) => {
          pointerEvent.preventDefault();
          pressKey(key);
        },
      }),
    ),
  );

  // ---------- Save ----------

  addButton.addEventListener("click", () => {
    const amount = Math.round(Number(formState.typedAmount) * 100) / 100;
    const spentOn = chosenDateKey();

    // Saved instantly to the offline cache; the server catches up in the background.
    const { saved } = addEntry(appState.familyCode, appState.currentUser, appState.myName, {
      type: formState.type,
      amount,
      category: formState.type === "received" ? RECEIVED_CATEGORY.id : formState.categoryId,
      note: formState.note.trim(),
      spentOn,
    });
    saved.catch((saveError) => showToast(friendlyErrorMessage(saveError), "error"));

    successFeedback();
    closeSheet();
    if (spentOn.slice(0, 7) !== appState.viewedMonthKey) showToast(`Saved in ${monthKeyToLabel(spentOn.slice(0, 7))}`, "success");
  });

  const sheetContent = createElement("div", { className: "add-sheet" }, [
    typeToggle,
    amountDisplay,
    categoryGrid,
    createElement("div", { className: "note-and-day" }, [noteInput, dayChips, datePicker]),
    keypad,
    addButton,
  ]);

  redraw();
  const closeSheet = openBottomSheet(sheetContent);
}
