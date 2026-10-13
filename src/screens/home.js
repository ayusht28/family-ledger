// Home tab: everything about this month on one screen.
//
//   ┌ October ‹ ›                         (A) ┐   month + family avatar
//   │ ₹4,758                                  │   big total, counts up when it changes
//   │ ▓▓▓▓▓▓▓░░░░░░  ₹569/day for 18 days     │   budget bar + the "safe to spend" line
//   │ ███▆▆▅▃ stacked categories + legend     │   where it went, in one bar
//   │ Repeat: [🛺 Auto ₹60] [🍛 Lunch ₹180]   │   one-tap repeats of frequent expenses
//   │ Today ─────────────────────── ₹240      │
//   │ 🍛 Canteen lunch               −₹180    │   the list
//   └─────────────────────────────────── (+) ─┘

import { createElement, clearElement, showToast, friendlyErrorMessage } from "../dom.js";
import { addEntry, deleteEntry } from "../data.js";
import { findCategory } from "../categories.js";
import { formatRupees, todayDateKey, toMonthKey, shiftMonthKey, monthKeyToLabel, monthKeyToShortName, dateKeyToFriendlyLabel, timestampToDate } from "../format.js";
import { calculateMonthTotals, describeDailyPace, buildMonthSummaryText, findFrequentEntries } from "../summary.js";
import { successFeedback } from "../haptics.js";
import { openAddEntrySheet } from "./add-sheet.js";
import { askToConfirm } from "./overlays.js";
import { Share } from "@capacitor/share";

// Remembered between redraws so the total animates from the old number to the new one.
let lastShownTotal = 0;

export function renderHomeTab(panelElement, appState, appActions) {
  // Keep the scroll position: live updates shouldn't jump the list back to the top.
  const previousScrollTop = panelElement.scrollTop;
  clearElement(panelElement);

  const monthlyBudget = appState.family?.monthlyBudget || 0;
  const monthTotals = calculateMonthTotals(appState.entries);
  const isCurrentMonth = appState.viewedMonthKey === toMonthKey(new Date());

  panelElement.append(
    renderTopBar(appState, appActions),
    renderHero(appState, monthTotals, monthlyBudget),
    monthTotals.spentByCategory.length ? renderCategoryStack(monthTotals) : null,
    isCurrentMonth ? renderRepeatChips(appState) : null,
    renderEntryList(appState),
    createElement("button", {
      className: "floating-add-button",
      attributes: { "aria-label": "Add" },
      text: "+",
      onClick: () => openAddEntrySheet(appState),
    }),
  );

  panelElement.scrollTop = previousScrollTop;
}

// ---------- Top bar ----------

function renderTopBar(appState, appActions) {
  const isCurrentMonth = appState.viewedMonthKey === toMonthKey(new Date());
  const myInitial = (appState.myName || "?").trim().charAt(0).toUpperCase();

  return createElement("header", { className: "top-bar" }, [
    createElement("div", { className: "month-nav" }, [
      createElement("button", {
        className: "chevron-button",
        text: "‹",
        attributes: { "aria-label": "Previous month" },
        onClick: () => appActions.showMonth(shiftMonthKey(appState.viewedMonthKey, -1)),
      }),
      createElement("h1", { className: "month-name", text: isCurrentMonth ? monthKeyToShortName(appState.viewedMonthKey) : monthKeyToLabel(appState.viewedMonthKey) }),
      createElement("button", {
        className: "chevron-button",
        text: "›",
        disabled: isCurrentMonth, // nothing to see in the future
        attributes: { "aria-label": "Next month" },
        onClick: () => appActions.showMonth(shiftMonthKey(appState.viewedMonthKey, 1)),
      }),
    ]),
    createElement("button", { className: "avatar avatar-button", text: myInitial, attributes: { "aria-label": "Family settings" }, onClick: appActions.openFamily }),
  ]);
}

// ---------- Hero ----------

function renderHero(appState, monthTotals, monthlyBudget) {
  const totalElement = createElement("p", { className: "hero-amount", text: formatRupees(lastShownTotal) });
  animateNumber(totalElement, lastShownTotal, monthTotals.totalSpent);
  lastShownTotal = monthTotals.totalSpent;

  const pace = describeDailyPace(appState.viewedMonthKey, monthTotals.totalSpent, monthlyBudget);

  let budgetBar = null;
  if (monthlyBudget > 0) {
    const usedFraction = monthTotals.totalSpent / monthlyBudget;
    budgetBar = createElement("div", { className: "budget-track", attributes: { "data-state": usedFraction >= 1 ? "over" : usedFraction >= 0.8 ? "warning" : "ok" } }, [
      createElement("div", { className: "budget-fill", style: `width: ${Math.min(usedFraction, 1) * 100}%` }),
    ]);
  }

  return createElement("section", { className: "hero" }, [
    createElement("div", { className: "hero-row" }, [
      createElement("span", { className: "eyebrow", text: monthlyBudget > 0 ? `Spent of ${formatRupees(monthlyBudget)}` : "Spent" }),
      createElement("button", {
        className: "share-summary-button",
        text: "Send to Dad ↗",
        onClick: () => shareMonthSummary(appState),
      }),
    ]),
    totalElement,
    budgetBar,
    createElement("div", { className: "hero-row" }, [
      pace ? createElement("span", { className: `pace-text tone-${pace.tone}`, text: pace.text }) : createElement("span"),
      monthTotals.totalReceived > 0 ? createElement("span", { className: "received-pill", text: `+${formatRupees(monthTotals.totalReceived)} received` }) : null,
    ]),
  ]);
}

/** Counts a number up (or down) over ~half a second. Small touch, feels alive. */
function animateNumber(element, fromValue, toValue) {
  if (fromValue === toValue || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    element.textContent = formatRupees(toValue);
    return;
  }
  const durationMilliseconds = 550;
  const startTime = performance.now();
  function step(now) {
    const progress = Math.min((now - startTime) / durationMilliseconds, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out: fast start, gentle landing
    element.textContent = formatRupees(Math.round(fromValue + (toValue - fromValue) * eased));
    if (progress < 1 && element.isConnected) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

async function shareMonthSummary(appState) {
  const summaryText = buildMonthSummaryText({
    monthKey: appState.viewedMonthKey,
    entries: appState.entries,
    monthlyBudget: appState.family?.monthlyBudget || 0,
  });
  try {
    // Dad has an iPhone, so he can't install the APK — a WhatsApp message keeps him in the loop.
    await Share.share({ text: summaryText, dialogTitle: "Send this month's summary" });
  } catch {
    try {
      await navigator.clipboard.writeText(summaryText);
      showToast("Summary copied — paste it in WhatsApp");
    } catch {
      showToast("Couldn't open sharing on this device.", "error");
    }
  }
}

// ---------- Where it went: one stacked bar ----------

function renderCategoryStack(monthTotals) {
  const totalSpent = monthTotals.totalSpent || 1;
  return createElement("section", { className: "category-stack" }, [
    createElement(
      "div",
      { className: "stack-bar" },
      monthTotals.spentByCategory.map(({ category, amount }) =>
        createElement("span", {
          className: "stack-segment",
          style: `flex-grow: ${amount}; background: ${category.color}`,
          attributes: { title: `${category.label} ${formatRupees(amount)}` },
        }),
      ),
    ),
    createElement(
      "div",
      { className: "stack-legend" },
      monthTotals.spentByCategory.map(({ category, amount }) =>
        createElement("span", { className: "legend-item" }, [
          createElement("span", { className: "legend-dot", style: `background: ${category.color}` }),
          createElement("span", { text: `${category.label} ` }),
          createElement("strong", { text: `${Math.round((amount / totalSpent) * 100)}%` }),
        ]),
      ),
    ),
  ]);
}

// ---------- One-tap repeats ----------

function renderRepeatChips(appState) {
  const frequentEntries = findFrequentEntries(appState.recentEntries, appState.currentUser.uid);
  if (frequentEntries.length === 0) return null;

  return createElement("section", { className: "repeat-section" }, [
    createElement("span", { className: "eyebrow", text: "Quick add" }),
    createElement(
      "div",
      { className: "repeat-row" },
      frequentEntries.map((template) => {
        const category = findCategory(template.category);
        return createElement(
          "button",
          { className: "repeat-chip", onClick: () => repeatEntry(appState, template) },
          [
            createElement("span", { text: category.emoji }),
            createElement("span", { className: "repeat-label", text: template.note || category.label }),
            createElement("strong", { text: formatRupees(template.amount) }),
          ],
        );
      }),
    ),
  ]);
}

/** Adds the same expense again for today, with an Undo instead of a confirm dialog. */
function repeatEntry(appState, template) {
  successFeedback();
  const { savedEntry, saved } = addEntry(appState.familyCode, appState.currentUser, appState.myName, {
    type: "spent",
    amount: template.amount,
    category: template.category,
    note: template.note || "",
    spentOn: todayDateKey(),
  });
  saved.catch((saveError) => showToast(friendlyErrorMessage(saveError), "error"));
  showToast(`Added ${formatRupees(template.amount)} · ${template.note || findCategory(template.category).label}`, "neutral", {
    label: "Undo",
    onClick: () => deleteEntry(appState.familyCode, savedEntry).catch((undoError) => showToast(friendlyErrorMessage(undoError), "error")),
  });
}

// ---------- The list ----------

function renderEntryList(appState) {
  if (appState.isLoadingEntries && appState.entries.length === 0) {
    return createElement("p", { className: "empty-state", text: "Loading…" });
  }
  if (appState.entries.length === 0) {
    return createElement("div", { className: "empty-state" }, [
      createElement("p", { className: "empty-emoji", text: "✨" }),
      createElement("p", { text: "A fresh month." }),
      createElement("p", { className: "muted-text", text: "Tap + to add your first expense." }),
    ]);
  }

  // Group by day, newest day first; newest entry first inside a day.
  const entriesByDay = new Map();
  for (const entry of appState.entries) {
    if (!entriesByDay.has(entry.spentOn)) entriesByDay.set(entry.spentOn, []);
    entriesByDay.get(entry.spentOn).push(entry);
  }

  return createElement(
    "section",
    { className: "entry-list" },
    [...entriesByDay.keys()]
      .sort()
      .reverse()
      .map((dayKey) => {
        const dayEntries = entriesByDay.get(dayKey).sort((first, second) => timestampToDate(second.createdAt) - timestampToDate(first.createdAt));
        const daySpent = dayEntries.filter((entry) => entry.type !== "received").reduce((sum, entry) => sum + entry.amount, 0);
        return createElement("div", { className: "day-group" }, [
          createElement("div", { className: "day-header" }, [
            createElement("span", { text: dateKeyToFriendlyLabel(dayKey) }),
            daySpent ? createElement("span", { text: formatRupees(daySpent) }) : null,
          ]),
          ...dayEntries.map((entry) => renderEntryRow(entry, appState)),
        ]);
      }),
  );
}

function renderEntryRow(entry, appState) {
  const category = findCategory(entry.category);
  const isReceived = entry.type === "received";
  const isMine = entry.createdBy === appState.currentUser.uid;
  // Show who added it only when it wasn't me — less noise on my own list.
  const subtitle = [entry.note ? category.label : null, isMine ? null : entry.createdByName].filter(Boolean).join(" · ");

  return createElement(
    "button",
    {
      className: "entry-row",
      // Only the person who added an entry can delete it (the rules enforce this too).
      onClick: isMine ? () => confirmAndDeleteEntry(entry, appState) : undefined,
      disabled: !isMine,
    },
    [
      createElement("span", { className: "entry-icon", style: `--category-color: ${category.color}`, text: category.emoji }),
      createElement("span", { className: "entry-text" }, [
        createElement("span", { className: "entry-title", text: entry.note || category.label }),
        subtitle ? createElement("span", { className: "entry-subtitle", text: subtitle }) : null,
      ]),
      createElement("span", { className: `entry-amount ${isReceived ? "is-received" : ""}`, text: `${isReceived ? "+" : ""}${formatRupees(entry.amount)}` }),
    ],
  );
}

async function confirmAndDeleteEntry(entry, appState) {
  const category = findCategory(entry.category);
  const shouldDelete = await askToConfirm({
    message: `Delete ${formatRupees(entry.amount)} · ${entry.note || category.label}?`,
    confirmLabel: "Delete",
    isDestructive: true,
  });
  if (!shouldDelete) return;
  deleteEntry(appState.familyCode, entry).catch((deleteError) => showToast(friendlyErrorMessage(deleteError), "error"));
  showToast("Deleted");
}
