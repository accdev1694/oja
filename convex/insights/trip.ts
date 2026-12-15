/** What a finished list actually cost: only what was ticked was bought. */

import type { Doc } from "../_generated/dataModel";

type Line = Pick<Doc<"listItems">, "isChecked" | "actualPrice" | "estimatedPrice" | "quantity">;

/** Null when nothing was ticked: such a trip says nothing about spending or saving. */
export function boughtTotal(items: Line[]): number | null {
  const bought = items.filter((i) => i.isChecked);
  if (bought.length === 0) return null;
  return bought.reduce((sum, i) => sum + (i.actualPrice || i.estimatedPrice || 0) * i.quantity, 0);
}
