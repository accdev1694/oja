/** Plain words for where a price came from and how old it is. */

const DAY = 86_400_000;

export function priceAge(date: number, now = Date.now()): string {
  const days = Math.max(0, Math.floor((now - date) / DAY));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 60) return `${days} days ago`;
  return `${Math.floor(days / 30)} months ago`;
}

export interface Origin {
  source: "own" | "shared" | "open";
  date: number;
  storeName?: string;
}

const SOURCES = { own: "Your receipt", shared: "Shopper's receipt", open: "Open Prices" };

interface Priced {
  priceSource?: string;
  priceOverride?: boolean;
}

const typed = (item: Priced) => item.priceOverride || item.priceSource === "manual";

/** Typed prices and estimates say what they are; only the rest need looking up. */
export const needsSighting = (item: Priced) => !typed(item) && item.priceSource !== "ai";

/** The line under a price. Where nothing matching was seen, nothing is claimed. */
export function priceOriginLabel(
  item: Priced,
  seen: Origin | null | undefined,
  now = Date.now()
): string | null {
  if (typed(item)) return "Typed price";
  if (item.priceSource === "ai") return "Estimate";
  if (!seen) return null;
  const where = seen.storeName ? ` at ${seen.storeName}` : "";
  return `${SOURCES[seen.source]}${where}, ${priceAge(seen.date, now)}`;
}
