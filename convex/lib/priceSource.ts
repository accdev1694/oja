/** Price provenance shared by listItems and pantry writers. */

export type ListPriceSource = "personal" | "crowdsourced" | "ai" | "manual";

/**
 * Map a pantry row's free-form priceSource to the listItems union. Only paid,
 * receipt and user-typed prices are trusted; anything else is an estimate.
 * "shopping_list" is the older restock label, which did not record the origin.
 */
export function listSourceFromPantry(pantrySource: string | undefined): ListPriceSource {
  if (pantrySource === "receipt" || pantrySource === "personal" || pantrySource === "shopping_list") {
    return "personal";
  }
  if (pantrySource === "user" || pantrySource === "manual") return "manual";
  if (pantrySource === "crowdsourced") return "crowdsourced";
  return "ai";
}

/** True when a pantry price was paid or typed, so it is not shown as "est.". */
export function isRealPantryPrice(pantrySource: string | undefined): boolean {
  const source = listSourceFromPantry(pantrySource);
  return source === "personal" || source === "manual";
}

/** What a ticked list item's price really is, in pantry terms. */
export function pantrySourceFromListItem(item: {
  actualPrice?: number;
  priceSource?: ListPriceSource;
  priceOverride?: boolean;
}): "personal" | "user" | "crowdsourced" | "ai_estimate" {
  if (item.actualPrice) return "personal";
  if (item.priceOverride || item.priceSource === "manual") return "user";
  if (item.priceSource === "personal") return "personal";
  if (item.priceSource === "crowdsourced") return "crowdsourced";
  return "ai_estimate";
}
