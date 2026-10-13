// Spending categories. Emoji instead of icon files keeps the APK tiny and
// makes every category recognisable at a glance. Each has its own colour for
// the stacked "where it went" bar. To add one, add a line here.

export const SPENDING_CATEGORIES = [
  { id: "food", label: "Food", emoji: "🍛", color: "#F59E0B" },
  { id: "travel", label: "Travel", emoji: "🛺", color: "#10B981" },
  { id: "college", label: "College", emoji: "📚", color: "#6366F1" },
  { id: "shopping", label: "Shopping", emoji: "🛍️", color: "#EC4899" },
  { id: "bills", label: "Recharge", emoji: "📱", color: "#0EA5E9" },
  { id: "health", label: "Health", emoji: "💊", color: "#EF4444" },
  { id: "fun", label: "Fun", emoji: "🎬", color: "#8B5CF6" },
  { id: "other", label: "Other", emoji: "📦", color: "#94A3B8" },
];

export const RECEIVED_CATEGORY = { id: "received", label: "Received", emoji: "💰", color: "#22C55E" };

const categoriesById = new Map([...SPENDING_CATEGORIES, RECEIVED_CATEGORY].map((category) => [category.id, category]));

/** Falls back to "Other" so an old or unknown category never breaks a row. */
export function findCategory(categoryId) {
  return categoriesById.get(categoryId) || categoriesById.get("other");
}
