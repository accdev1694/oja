/** The real sighting behind a shown price, so the app can say where it came from. */

import type { Evidence } from "./priceAnchors";
import { isSameSize, sizeLabel } from "./sameSize";

export interface Sighting {
  source: Evidence["source"];
  date: number;
  storeId?: string;
}

interface Shown {
  price: number;
  size?: string;
  storeId?: string;
}

/**
 * A sighting of exactly this price and pack, or undefined: a price nothing was
 * seen at is an estimate. Your own receipt wins, then this shop, then the newest.
 */
export function findSighting(shown: Shown, rows: Evidence[]): Sighting | undefined {
  const same = rows.filter((row) => {
    if (Math.abs(row.price - shown.price) >= 0.005) return false;
    if (!shown.size) return true;
    const size = sizeLabel(row.size, row.unit);
    return size !== undefined && isSameSize(shown.size, size);
  });
  const rank = (row: Evidence) => (row.source === "own" ? 0 : shown.storeId && row.storeId === shown.storeId ? 1 : 2);
  const best = same.sort((a, b) => rank(a) - rank(b) || b.date - a.date)[0];
  return best && { source: best.source, date: best.date, storeId: best.storeId };
}
