/** The price offered on a product scan, found the way list item prices are. */

import { api } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { knownPrice } from "../lib/knownPrice";
import { boundedGuess } from "../lib/priceAnchors";
import type { ScanPriceSource } from "../lib/priceSource";
import { priceEvidence } from "../priceEvidence";

export interface ScanReading {
  name: string;
  brand?: string;
  size?: string;
  unit?: string;
  /** What the photo reading itself guessed */
  guess?: number;
}

export interface ScanPrice {
  estimatedPrice?: number;
  priceSource?: ScanPriceSource;
}

/** The estimate is asked by name alone, and an unnamed brand is priced as own label. */
const withBrand = ({ name, brand }: ScanReading) =>
  !brand || name.toLowerCase().includes(brand.toLowerCase()) ? name : `${brand} ${name}`;

/** Never throws: a failed price lookup must not fail the scan. */
export async function scanPrice(ctx: ActionCtx, reading: ScanReading): Promise<ScanPrice> {
  const { name, brand, size, unit } = reading;

  const paid = await knownPrice(ctx, { name, brand, size }).catch(() => undefined);
  if (paid) return { estimatedPrice: paid.price, priceSource: paid.source };

  const estimate: { estimatedPrice?: number; priceSource?: ScanPriceSource } | null = await ctx
    .runAction(api.ai.estimateItemPrice, { itemName: withBrand(reading), size, unit })
    .catch(() => null);
  if (estimate?.estimatedPrice) {
    // With no size read, a paid price is for a pack this may not be
    return { estimatedPrice: estimate.estimatedPrice, priceSource: size ? (estimate.priceSource ?? "ai") : "ai" };
  }

  const anchor = (await priceEvidence(ctx, { name, brand, size }).catch(() => undefined))?.anchor;
  const price = boundedGuess(reading.guess, anchor);
  return price === undefined ? {} : { estimatedPrice: price, priceSource: "ai" };
}
