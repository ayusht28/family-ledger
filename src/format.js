// Small helpers for turning numbers and dates into the text people read.

const rupeeFormatter = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const rupeeFormatterWithPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ₹12,450 — or ₹12,450.50 only when there are paise, so whole amounts stay clean. */
export function formatRupees(amount) {
  const safeAmount = Number(amount) || 0;
  return Number.isInteger(safeAmount) ? rupeeFormatter.format(safeAmount) : rupeeFormatterWithPaise.format(safeAmount);
}

/** "2026-10-13" for a Date, using the phone's local day (not UTC, which would be wrong late at night in India). */
export function toDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayDateKey() {
  return toDateKey(new Date());
}

/** "2026-10" for the month containing a given date. */
export function toMonthKey(date) {
  return toDateKey(date).slice(0, 7);
}

export function shiftMonthKey(monthKey, monthsToShift) {
  const [year, month] = monthKey.split("-").map(Number);
  return toMonthKey(new Date(year, month - 1 + monthsToShift, 1));
}

export function monthKeyToLabel(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export function monthKeyToShortName(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-IN", { month: "long" });
}

/** "Today", "Yesterday", or "Mon, 11 Oct" — the way people actually talk about days. */
export function dateKeyToFriendlyLabel(dateKey) {
  const today = todayDateKey();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  if (dateKey === today) return "Today";
  if (dateKey === toDateKey(yesterdayDate)) return "Yesterday";
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/** Firestore Timestamp (or nothing yet) → JS Date. */
export function timestampToDate(firestoreTimestamp) {
  if (!firestoreTimestamp) return new Date();
  if (typeof firestoreTimestamp.toDate === "function") return firestoreTimestamp.toDate();
  return new Date(firestoreTimestamp);
}

export function formatClockTime(date) {
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}
