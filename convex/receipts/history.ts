/** The shopper's own record of what they paid, one row per receipt line. */

import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { normalizeStoreName } from "../lib/storeNormalizer";
import { pricesCanBeShared } from "./trust";

/** Rewrites the receipt's rows, so saving it again never counts it twice. */
export async function saveOwnHistory(ctx: MutationCtx, receipt: Doc<"receipts">): Promise<number> {
  // Older receipts hold rows that cannot be rebuilt, so only a hidden one loses them
  const rebuild = !receipt.isHidden && !receipt.isAdminSeed && pricesCanBeShared(receipt);
  if (!rebuild && !receipt.isHidden) return 0;

  const old = await ctx.db.query("priceHistory").withIndex("by_receipt", (q) => q.eq("receiptId", receipt._id)).collect();
  for (const row of old) await ctx.db.delete(row._id);
  if (!rebuild) return 0;

  const user = await ctx.db.get(receipt.userId);
  if (!user) return 0;
  const normalizedStoreId = normalizeStoreName(receipt.storeName);
  const region = user.postcodePrefix || user.country || "UK";
  const now = Date.now();

  for (const item of receipt.items) {
    // Named and sized as the shared prices are, so the same lookup finds both
    const cleaned = cleanItemForStorage(item.name, item.size, item.unit);
    await ctx.db.insert("priceHistory", {
      userId: receipt.userId,
      receiptId: receipt._id,
      itemName: cleaned.name,
      normalizedName: cleaned.name.toLowerCase().trim(),
      ...(cleaned.size && { size: cleaned.size }),
      ...(cleaned.unit && { unit: cleaned.unit }),
      price: item.totalPrice,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      storeName: receipt.storeName,
      storeAddress: receipt.storeAddress,
      ...(normalizedStoreId && { normalizedStoreId }),
      region,
      purchaseDate: receipt.purchaseDate,
      createdAt: now,
    });
  }
  return receipt.items.length;
}
