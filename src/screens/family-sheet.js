// Family sheet (opened from the avatar button): join code, members, budget, your name.
// It's a sheet rather than a tab because it's visited rarely — keeping the
// bottom bar down to two tabs makes the app feel simpler.

import { Share } from "@capacitor/share";
import { createElement, clearElement, showToast, friendlyErrorMessage } from "../dom.js";
import { updateMonthlyBudget, updateMyName } from "../data.js";
import { formatRupees } from "../format.js";
import { openBottomSheet, askToConfirm } from "./overlays.js";

// The open sheet's content area, so live updates (Mom joining) can redraw it.
let openSheetContent = null;

export function openFamilySheet(appState, appActions) {
  openSheetContent = createElement("div", { className: "family-sheet" });
  drawSheetContent(appState, appActions);
  openBottomSheet(openSheetContent, {
    onClose: () => {
      openSheetContent = null;
    },
  });
}

export function refreshFamilySheet(appState, appActions) {
  if (!openSheetContent) return;
  // Don't redraw while someone is typing their budget or name.
  if (openSheetContent.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
  drawSheetContent(appState, appActions);
}

function drawSheetContent(appState, appActions) {
  clearElement(openSheetContent);
  openSheetContent.append(
    renderCodeBlock(appState),
    renderMembers(appState),
    renderSettingRow({
      label: "Monthly budget",
      prefix: "₹",
      value: appState.family?.monthlyBudget ? String(appState.family.monthlyBudget) : "",
      placeholder: "No budget",
      inputMode: "numeric",
      onSave: (typedValue) => saveBudget(appState, typedValue),
    }),
    renderSettingRow({
      label: "Your name",
      value: appState.myName,
      placeholder: "Your name",
      inputMode: "text",
      onSave: (typedValue) => saveName(appState, typedValue),
    }),
    createElement("button", {
      className: "text-button danger-text",
      text: "Leave on this phone",
      onClick: async () => {
        const shouldLeave = await askToConfirm({
          message: "This phone will stop seeing the family's expenses and chat. You can rejoin with the code.",
          confirmLabel: "Leave",
          isDestructive: true,
        });
        if (shouldLeave) appActions.leaveFamilyOnThisPhone();
      },
    }),
  );
}

/** "ABCD EFGH" — split in half so it's easy to read out over a call. */
function formatCodeForReading(familyCode) {
  const halfway = Math.ceil(familyCode.length / 2);
  return `${familyCode.slice(0, halfway)} ${familyCode.slice(halfway)}`;
}

function renderCodeBlock(appState) {
  async function shareCode() {
    try {
      // Native Android share sheet → WhatsApp, SMS, etc.
      await Share.share({ text: `Join our Family Ledger with this code: ${appState.familyCode}`, dialogTitle: "Send the family code" });
    } catch {
      // No share sheet (desktop browser) or it was dismissed: copy instead.
      try {
        await navigator.clipboard.writeText(appState.familyCode);
        showToast("Code copied");
      } catch {
        showToast(`Code: ${appState.familyCode}`);
      }
    }
  }

  return createElement("button", { className: "code-block", onClick: shareCode }, [
    createElement("span", { className: "eyebrow", text: "Family code · tap to share" }),
    createElement("span", { className: "family-code", text: formatCodeForReading(appState.familyCode) }),
  ]);
}

function renderMembers(appState) {
  const members = Object.entries(appState.family?.members || {});
  return createElement(
    "div",
    { className: "member-strip" },
    members.map(([memberId, memberName]) =>
      createElement("div", { className: "member-chip" }, [
        createElement("span", { className: "avatar", text: (memberName || "?").trim().charAt(0).toUpperCase() }),
        createElement("span", { text: memberId === appState.currentUser.uid ? `${memberName} (you)` : memberName }),
      ]),
    ),
  );
}

/** One "label · input · Save" row. Save appears only once the value changes, to keep things calm. */
function renderSettingRow({ label, prefix, value, placeholder, inputMode, onSave }) {
  const input = createElement("input", {
    className: "setting-input",
    value,
    attributes: { placeholder, inputmode: inputMode, maxlength: 30, "aria-label": label, enterkeyhint: "done" },
  });
  const saveButton = createElement("button", { className: "pill-button", text: "Save", attributes: { hidden: true } });

  input.addEventListener("input", () => {
    saveButton.hidden = input.value.trim() === value;
  });
  const save = async () => {
    input.blur();
    saveButton.hidden = true;
    await onSave(input.value.trim());
  };
  saveButton.addEventListener("click", save);
  input.addEventListener("keydown", (keyEvent) => {
    if (keyEvent.key === "Enter") save();
  });

  return createElement("label", { className: "setting-row" }, [
    createElement("span", { className: "setting-label", text: label }),
    createElement("span", { className: "setting-control" }, [prefix ? createElement("span", { className: "muted-text", text: prefix }) : null, input, saveButton]),
  ]);
}

async function saveBudget(appState, typedValue) {
  const typedBudget = Number(typedValue.replace(/,/g, "") || 0);
  if (!Number.isFinite(typedBudget) || typedBudget < 0 || typedBudget >= 10_000_000) {
    showToast("Enter a valid amount, or leave it empty for no budget.");
    return;
  }
  // Not awaited: with the offline cache the change shows up instantly; the
  // promise only settles once the server confirms.
  updateMonthlyBudget(appState.familyCode, Math.round(typedBudget)).catch((saveError) => showToast(friendlyErrorMessage(saveError), "error"));
  showToast(typedBudget ? `Budget: ${formatRupees(typedBudget)}/month` : "Budget removed", "success");
}

async function saveName(appState, typedValue) {
  if (!typedValue) {
    showToast("Name can't be empty.");
    return;
  }
  updateMyName(appState.familyCode, appState.currentUser, typedValue).catch((saveError) => showToast(friendlyErrorMessage(saveError), "error"));
  showToast("Name updated", "success");
}
