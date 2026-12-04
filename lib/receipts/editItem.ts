/** Edits to a scanned line. Always returns a new object: the saved receipt is the basis for totals. */

import { cleanItemForStorage, formatItemDisplay } from "../../convex/lib/itemNameParser";

interface Line {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  size?: string;
  unit?: string;
}

/** The typed text is the whole description, so a size can be corrected or removed. */
export function editItemName<T extends Line>(item: T, typed: string): T {
  const text = typed.trim();
  if (!text || text === formatItemDisplay(item.name, item.size, item.unit)) return item;
  const cleaned = cleanItemForStorage(text, undefined, undefined);
  return { ...item, name: cleaned.name, size: cleaned.size, unit: cleaned.unit };
}

export function editItemPrice<T extends Line>(item: T, typed: string): T {
  const price = parseFloat(typed);
  if (Number.isNaN(price) || price <= 0) return item;
  return { ...item, totalPrice: price, unitPrice: price / (item.quantity || 1) };
}
