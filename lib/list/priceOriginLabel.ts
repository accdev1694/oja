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

/**
 * The line under a price. A price with no matching sighting is only called an
 * estimate when it was one; otherwise nothing is claimed about it.
 */
export function priceOriginLabel(
  item: { priceSource?: string; priceOverride?: boolean },
  seen: Origin | null | undefined,
  now = Date.now()
): string | null {
  if (item.priceOverride || item.priceSource === "manual") return "Your price";
  if (seen === undefined) return null;
  if (seen === null) return item.priceSource === "ai" ? "Estimate" : null;
  const where = seen.storeName ? ` at ${seen.storeName}` : "";
  return `${SOURCES[seen.source]}${where}, ${priceAge(seen.date, now)}`;
}
