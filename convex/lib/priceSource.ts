/** Price provenance shared by listItems writers. */

export type ListPriceSource = "personal" | "crowdsourced" | "ai" | "manual";

/**
 * Map a pantry row's free-form priceSource to the listItems union. Only receipt
 * and user-typed prices are trusted; anything else is shown as an estimate.
 */
export function listSourceFromPantry(pantrySource: string | undefined): ListPriceSource {
  if (pantrySource === "receipt") return "personal";
  if (pantrySource === "user") return "manual";
  if (pantrySource === "crowdsourced") return "crowdsourced";
  return "ai";
}
