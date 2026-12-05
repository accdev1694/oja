import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { enrichGlobalFromReceipt } from "../lib/globalEnrichment";
import { normalizeStoreName } from "../lib/storeNormalizer";
import { sharedLines } from "./trust";

/**
 * Adds a receipt's prices to the shared data, once. The lines, shop and date are
 * the server's reading of the photo, so editing or re-saving the receipt cannot
 * repeat them or move them to another shop or day.
 */
export async function shareReceiptPrices(ctx: MutationCtx, receiptId: Id<"receipts">): Promise<number> {
  const receipt = await ctx.db.get(receiptId);
  // An unreadable date is not shared: an old receipt would pass as today's
  if (!receipt || receipt.sharedAt || !receipt.readStoreName || !receipt.readPurchaseDate) return 0;
  const lines = sharedLines(receipt, receipt.items);
  if (lines.length === 0) return 0;

  const now = Date.now();
  await ctx.db.patch(receiptId, { sharedAt: now });
  await enrichGlobalFromReceipt(ctx, {
    userId: receipt.userId,
    storeName: receipt.readStoreName,
    normalizedStoreId: normalizeStoreName(receipt.readStoreName) ?? undefined,
    purchaseDate: Math.min(receipt.readPurchaseDate, now),
    items: lines,
  });
  return lines.length;
}
