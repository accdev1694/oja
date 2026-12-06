/**
 * The price offered on a product scan, judged by the same evidence rules as list
 * item prices. No AI is asked here: the photo reading has already guessed.
 */

import type { ActionCtx } from "../_generated/server";
import { knownPrice } from "../lib/knownPrice";
import { boundedGuess, isFirm } from "../lib/priceAnchors";
import type { ScanPriceSource } from "../lib/priceSource";
import { priceEvidence } from "../priceEvidence";
import { sizeLabel } from "../lib/sameSize";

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

/** Never throws: a failed price lookup must not fail the scan. */
export async function scanPrice(ctx: ActionCtx, reading: ScanReading): Promise<ScanPrice> {
  const { name, brand } = reading;
  const size = sizeLabel(reading.size, reading.unit);

  const paid = await knownPrice(ctx, { name, brand, size }).catch(() => undefined);
  if (paid) return { estimatedPrice: paid.price, priceSource: paid.source };

  const anchor = (await priceEvidence(ctx, { name, brand, size }).catch(() => undefined))?.anchor;
  const price = boundedGuess(reading.guess, anchor);
  if (price === undefined) return {};
  // Paid only when the figure is the evidence's own, for the size that was read
  if (size && anchor && isFirm(anchor) && price === anchor.price) {
    return { estimatedPrice: price, priceSource: anchor.source === "own" ? "personal" : "crowdsourced" };
  }
  return { estimatedPrice: price, priceSource: "ai" };
}
