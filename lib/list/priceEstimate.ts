import { formatPrice } from "@/lib/currency/currencyUtils";

interface PricedItem {
  actualPrice?: number;
  estimatedPrice?: number;
  priceOverride?: boolean;
  priceSource?: "personal" | "crowdsourced" | "ai" | "manual";
}

/** True when the price shown is a guess: AI sourced, or an estimate with no source. */
export function isEstimatedPrice(item: PricedItem): boolean {
  if (item.actualPrice || item.priceOverride) return false;
  if (item.priceSource === "ai") return true;
  return !item.priceSource && !!item.estimatedPrice;
}

/** "~£1.50 est." for estimates, "£1.50" otherwise. */
export function formatItemPrice(amount: number, currency: string, estimated: boolean): string {
  const price = formatPrice(amount, currency);
  return estimated ? `~${price} est.` : price;
}
