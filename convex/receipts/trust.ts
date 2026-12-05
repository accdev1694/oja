import type { Doc } from "../_generated/dataModel";

/**
 * Shared price data is only taken from receipts the server read from a photo.
 * `details` is set from that reading and nothing the app sends can set it.
 */
export function pricesCanBeShared(receipt: Pick<Doc<"receipts">, "details" | "fraudFlags">): boolean {
  return !!receipt.details && !receipt.fraudFlags?.includes("duplicate_hash");
}
