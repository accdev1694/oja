/**
 * The one order every price follows: a receipt from the shop being shopped at,
 * then anyone's receipt from any shop or area, and only then an estimate.
 */

import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { resolvePrice } from "./priceResolver";
import { sizeFit } from "./sameSize";
import { normalizeStoreName } from "./storeNormalizer";
import type { ListPriceSource } from "./priceSource";

export interface Wanted {
  name: string;
  size?: string;
  unit?: string;
  /** Shop id or display name */
  store?: string;
  userId?: Id<"users">;
}

export interface ReceiptPrice {
  price: number;
  source: "personal" | "crowdsourced";
  confidence: number;
  atShop: boolean;
}

/** Whether a scanned line may reprice a list item: not typed over, and not another size. */
export function canTakeLine(
  item: { priceOverride?: boolean; priceSource?: string; size?: string; unit?: string },
  line: { size?: string; unit?: string }
): boolean {
  return !item.priceOverride && item.priceSource !== "manual" && sizeFit(item.size, item.unit, line) !== "wrong";
}

export const storeKey =(store?: string) =>
  store ? (normalizeStoreName(store) ?? store.toLowerCase().trim()) : undefined;

/** The price someone really paid for this item, or null when no receipt has it. */
export async function receiptPrice(ctx: QueryCtx | MutationCtx, wanted: Wanted): Promise<ReceiptPrice | null> {
  const store = storeKey(wanted.store);
  const found = await resolvePrice(
    ctx,
    wanted.name.toLowerCase().trim(),
    wanted.size ?? "",
    wanted.unit ?? "",
    undefined,
    store,
    wanted.userId,
    undefined
  );
  if (found.price === null || found.priceSource === "ai") return null;
  return {
    price: found.price,
    source: found.priceSource,
    confidence: found.confidence,
    atShop: !!store && storeKey(found.storeName ?? undefined) === store,
  };
}

export interface Priced {
  price?: number;
  source?: ListPriceSource;
  confidence?: number;
}

/**
 * What a list item should be saved with. A typed price is kept. A receipt price
 * replaces an estimate, and one from this shop replaces any other receipt price.
 */
export async function preferReceipt(ctx: QueryCtx | MutationCtx, current: Priced, wanted: Wanted): Promise<Priced> {
  if (current.source === "manual") return current;
  const found = await receiptPrice(ctx, wanted);
  if (!found) return current;
  const estimate = current.price === undefined || !current.source || current.source === "ai";
  if (!estimate && !found.atShop) return current;
  return { price: found.price, source: found.source, confidence: found.confidence };
}
