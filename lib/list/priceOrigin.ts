/** Where the price in an add form came from, so it is saved with an honest label. */
import type { ListPriceSource } from "@/convex/lib/priceSource";

/** Normalise the labels used by suggestions, variants and pantry rows. */
export function toListPriceSource(source: string | undefined): ListPriceSource | undefined {
  if (source === "personal" || source === "crowdsourced" || source === "manual" || source === "ai") {
    return source;
  }
  return source === "ai_estimate" ? "ai" : undefined;
}

interface PricedOption {
  price?: number | null;
  priceSource?: string;
}

export interface PriceCandidates {
  /** The user typed the value being added */
  typed?: boolean;
  variant?: PricedOption | null;
  suggestion?: { estimatedPrice?: number; priceSource?: string } | null;
  /** currentPrices.getEstimate's cheapest row */
  estimate?: { price: number; storeName?: string } | null;
}

function samePrice(a: number, b: number | null | undefined): boolean {
  return b != null && a.toFixed(2) === b.toFixed(2);
}

/** Undefined means unknown: the server then treats the price as an estimate. */
export function priceOrigin(
  price: number | undefined,
  { typed, variant, suggestion, estimate }: PriceCandidates
): ListPriceSource | undefined {
  if (price === undefined) return undefined;
  if (typed) return "manual";
  if (variant && samePrice(price, variant.price)) return toListPriceSource(variant.priceSource);
  if (suggestion && samePrice(price, suggestion.estimatedPrice)) {
    return toListPriceSource(suggestion.priceSource);
  }
  if (estimate && samePrice(price, estimate.price)) {
    return estimate.storeName === "AI Estimate" ? "ai" : "crowdsourced";
  }
  return undefined;
}
