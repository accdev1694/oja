/** Matching a receipt's lines to what the shopper had listed or stocked. */

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { CandidateItem, learnMapping, matchReceiptItems, ReceiptItem } from "../lib/itemMatcher";
import { canTakeLine } from "../lib/receiptPrice";
import { mappingStore } from "../receipts/trust";

/**
 * Prices matched list items and files the unmatched lines for the shopper to
 * place. `teach` records the mappings for everyone, which must happen once only.
 */
export async function matchReceipt(ctx: MutationCtx, userId: Id<"users">, receipt: Doc<"receipts">, teach: boolean) {
  const storeId = receipt.normalizedStoreId || "unknown";
  const candidates: CandidateItem[] = [];

  const activeLists = await ctx.db
    .query("shoppingLists")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "active"))
    .collect();

  for (const list of activeLists.filter((l) => !l.normalizedStoreId || l.normalizedStoreId === storeId)) {
    const listItems = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", list._id)).collect();
    for (const item of listItems) {
      if (!item.isChecked) {
        candidates.push({ id: item._id, type: "list_item", name: item.name, category: item.category, estimatedPrice: item.estimatedPrice });
      }
    }
  }

  const pantryItems = await ctx.db.query("pantryItems").withIndex("by_user", (q) => q.eq("userId", userId)).take(100);
  for (const item of pantryItems) {
    candidates.push({ id: item._id, type: "pantry_item", name: item.name, category: item.category, estimatedPrice: item.lastPrice });
  }

  const receiptItems: ReceiptItem[] = receipt.items.map((item) => ({
    name: item.name,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    category: item.category,
  }));

  const { matched, unmatched } = await matchReceiptItems(ctx, receiptItems, candidates, storeId);

  const now = Date.now();
  let pendingCount = 0;
  for (const result of unmatched) {
    const existing = await ctx.db
      .query("pendingItemMatches")
      .withIndex("by_receipt", (q) => q.eq("receiptId", receipt._id))
      .filter((q) => q.eq(q.field("receiptItemName"), result.receiptItem.name))
      .first();
    if (existing) {
      if (existing.status === "pending") pendingCount++;
      continue;
    }
    await ctx.db.insert("pendingItemMatches", {
      userId,
      receiptId: receipt._id,
      receiptItemName: result.receiptItem.name,
      receiptItemPrice: result.receiptItem.unitPrice,
      receiptItemQuantity: result.receiptItem.quantity,
      candidateMatches: result.allCandidates.slice(0, 5).map((c) => ({
        listItemId: c.candidate.type === "list_item" ? (c.candidate.id as Id<"listItems">) : undefined,
        pantryItemId: c.candidate.type === "pantry_item" ? (c.candidate.id as Id<"pantryItems">) : undefined,
        scannedProductName: c.candidate.name,
        matchScore: c.score,
        matchReason: c.reasons.join(", "),
      })),
      status: "pending",
      createdAt: now,
    });
    pendingCount++;
  }

  let autoMatched = 0;
  for (const result of matched) {
    if (!result.bestMatch) continue;
    const shop = teach ? mappingStore(receipt, result.receiptItem.name, result.receiptItem.unitPrice) : null;
    if (shop) {
      await learnMapping(ctx, shop, result.receiptItem.name, result.bestMatch.name, result.bestMatch.category, result.receiptItem.unitPrice, userId);
    }
    if (result.bestMatch.type === "list_item") {
      const matchedItemId = ctx.db.normalizeId("listItems", result.bestMatch.id as string);
      const listItem = matchedItemId ? await ctx.db.get(matchedItemId) : null;
      const line = receipt.items.find(
        (l) => l.name === result.receiptItem.name && l.unitPrice === result.receiptItem.unitPrice
      );
      // A typed price or another size stays as it is
      if (matchedItemId && listItem && canTakeLine(listItem, line ?? {})) {
        await ctx.db.patch(matchedItemId, {
          estimatedPrice: result.receiptItem.unitPrice,
          priceSource: "personal",
          priceConfidence: 0.95,
          updatedAt: now,
        });
        autoMatched++;
      }
    }
  }

  return { autoMatched, pendingCount, totalReceiptItems: receiptItems.length };
}
