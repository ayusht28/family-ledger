// Month maths shared by the Home screen and the "send summary to Dad" message.

import { findCategory } from "./categories.js";
import { formatRupees, toMonthKey, monthKeyToLabel } from "./format.js";

/** Totals for a list of entries: spent, received, and spent per category (biggest first). */
export function calculateMonthTotals(entries) {
  let totalSpent = 0;
  let totalReceived = 0;
  const spentPerCategory = new Map();

  for (const entry of entries) {
    if (entry.type === "received") {
      totalReceived += entry.amount;
    } else {
      totalSpent += entry.amount;
      spentPerCategory.set(entry.category, (spentPerCategory.get(entry.category) || 0) + entry.amount);
    }
  }

  const spentByCategory = [...spentPerCategory.entries()]
    .map(([categoryId, amount]) => ({ category: findCategory(categoryId), amount }))
    .sort((first, second) => second.amount - first.amount);

  return { totalSpent, totalReceived, spentByCategory };
}

/**
 * The one line that actually helps day to day:
 *   with a budget    → "₹569/day for the next 18 days" (how much is safe to spend)
 *   without a budget → "₹340/day so far" (average)
 * For past months it just reports the daily average.
 */
export function describeDailyPace(monthKey, totalSpent, monthlyBudget) {
  const [year, month] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const isCurrentMonth = monthKey === toMonthKey(new Date());
  const daysElapsed = isCurrentMonth ? new Date().getDate() : daysInMonth;

  if (monthlyBudget > 0 && isCurrentMonth) {
    const daysLeftIncludingToday = daysInMonth - daysElapsed + 1;
    const remainingBudget = monthlyBudget - totalSpent;
    if (remainingBudget <= 0) return { tone: "over", text: `${formatRupees(-remainingBudget)} over budget` };
    const safePerDay = Math.floor(remainingBudget / daysLeftIncludingToday);
    const dayWord = daysLeftIncludingToday === 1 ? "today" : `for ${daysLeftIncludingToday} days`;
    return { tone: "ok", text: `${formatRupees(safePerDay)}/day ${dayWord}` };
  }

  if (totalSpent === 0) return null;
  return { tone: "neutral", text: `${formatRupees(Math.round(totalSpent / daysElapsed))}/day ${isCurrentMonth ? "so far" : "average"}` };
}

/** Plain-text month summary for WhatsApp — so Dad stays in the loop without installing anything. */
export function buildMonthSummaryText({ monthKey, entries, monthlyBudget }) {
  const { totalSpent, totalReceived, spentByCategory } = calculateMonthTotals(entries);
  const lines = [`*Expenses · ${monthKeyToLabel(monthKey)}*`, ""];

  lines.push(`Spent: *${formatRupees(totalSpent)}*${monthlyBudget > 0 ? ` of ${formatRupees(monthlyBudget)} budget` : ""}`);
  if (totalReceived > 0) lines.push(`Received: ${formatRupees(totalReceived)}`);

  if (spentByCategory.length) {
    lines.push("");
    for (const { category, amount } of spentByCategory) lines.push(`${category.emoji} ${category.label}: ${formatRupees(amount)}`);
  }

  const pace = describeDailyPace(monthKey, totalSpent, monthlyBudget);
  if (pace) lines.push("", pace.text);

  lines.push("", "— sent from Family Ledger");
  return lines.join("\n");
}

/**
 * Expenses I add again and again (same category, note and amount) become
 * one-tap "repeat" chips. Ranked by how often, then how recently.
 */
export function findFrequentEntries(recentEntries, myUserId, maximumCount = 6) {
  const groups = new Map();
  for (const entry of recentEntries) {
    if (entry.createdBy !== myUserId || entry.type !== "spent") continue;
    const groupKey = `${entry.category}|${(entry.note || "").trim().toLowerCase()}|${entry.amount}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { template: entry, timesUsed: 0, firstSeenIndex: groups.size });
    groups.get(groupKey).timesUsed += 1;
  }
  return [...groups.values()]
    .sort((first, second) => second.timesUsed - first.timesUsed || first.firstSeenIndex - second.firstSeenIndex)
    .slice(0, maximumCount)
    .map((group) => group.template);
}
