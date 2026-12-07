import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, MutationCtx } from "../_generated/server";
import { 
  matchReceiptItems, 
  learnMapping, 
  findLearnedMapping, 
  type ReceiptItem, 
  type CandidateItem 
} from "../lib/itemMatcher";
import { isDuplicateItemName } from "../lib/fuzzyMatch";
import { mappingStore } from "../receipts/trust";
import { canTakeLine } from "../lib/receiptPrice";

/** The signed-in shopper's own receipt, or an error. */
async function ownReceipt(ctx: MutationCtx, receiptId: Id<"receipts">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique();
  if (!user) throw new Error("User not found");
  const receipt = await ctx.db.get(receiptId);
  if (!receipt || receipt.userId !== user._id) throw new Error("Unauthorized");
  return { user, receipt };
}

export const improveArchivedListPrices = mutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const { user, receipt } = await ownReceipt(ctx, args.receiptId);
    return await improveArchivedFrom(ctx, user._id, receipt);
  },
});

export const refreshActiveListsFromReceipt = mutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const { user, receipt } = await ownReceipt(ctx, args.receiptId);
    return await refreshActiveFrom(ctx, user._id, receipt);
  },
});

export async function improveArchivedFrom(ctx: MutationCtx, userId: Id<"users">, receipt: Doc<"receipts">) {
    const receiptStoreId = receipt.normalizedStoreId;
    if (!receiptStoreId) return { updated: 0 };

    const lines = new Map<string, (typeof receipt.items)[number][]>();
    for (const line of receipt.items) {
      const key = line.name.toLowerCase().trim();
      lines.set(key, [...(lines.get(key) ?? []), line]);
    }
    if (lines.size === 0) return { updated: 0 };

    const archivedLists = await ctx.db.query("shoppingLists").withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "archived")).collect();
    const completedLists = await ctx.db.query("shoppingLists").withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "completed")).collect();
    const sameLists = [...archivedLists, ...completedLists].filter(l => l.normalizedStoreId === receiptStoreId);

    let updated = 0;
    const now = Date.now();
    for (const list of sameLists) {
      const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", list._id)).collect();
      for (const item of items) {
        if (item.actualPrice != null) continue;
        const newPrice = lines.get(item.name.toLowerCase().trim())?.find((line) => canTakeLine(item, line))?.unitPrice;
        if (newPrice !== undefined && newPrice !== item.estimatedPrice) {
          await ctx.db.patch(item._id, { estimatedPrice: newPrice, priceSource: "crowdsourced", updatedAt: now });
          updated++;
        }
      }
    }
    return { updated };
}

export async function refreshActiveFrom(ctx: MutationCtx, userId: Id<"users">, receipt: Doc<"receipts">) {
    const receiptStoreId = receipt.normalizedStoreId;
    if (!receiptStoreId) return { updated: 0, listsUpdated: 0 };

    const lineOf = (match: ReceiptItem) =>
      receipt.items.find((l) => l.name === match.name && l.unitPrice === match.unitPrice) ?? {};
    const receiptItemsForMatching: ReceiptItem[] = receipt.items.map((item) => ({
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      category: item.category,
    }));
    if (receiptItemsForMatching.length === 0) return { updated: 0, listsUpdated: 0, learned: 0 };

    const activeLists = await ctx.db.query("shoppingLists").withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "active")).collect();
    const sameStoreLists = activeLists.filter(l => l.normalizedStoreId === receiptStoreId);
    if (sameStoreLists.length === 0) return { updated: 0, listsUpdated: 0, learned: 0 };

    const now = Date.now();
    let totalUpdated = 0;
    let listsUpdated = 0;
    let learned = 0;

    for (const list of sameStoreLists) {
      const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", list._id)).collect();
      const candidates: CandidateItem[] = items.filter((item) => !item.isChecked && !item.priceOverride && item.priceSource !== "manual").map((item) => ({
        id: item._id,
        type: "list_item" as const,
        name: item.name,
        category: item.category,
        estimatedPrice: item.estimatedPrice,
      }));

      if (candidates.length === 0) continue;

      const { matched } = await matchReceiptItems(ctx, receiptItemsForMatching, candidates, receiptStoreId);
      let listItemsUpdated = 0;

      for (const result of matched) {
        if (result.bestMatch && result.matchScore >= 70) {
          const listItem = items.find((i) => i._id === result.bestMatch!.id);
          if (listItem && canTakeLine(listItem, lineOf(result.receiptItem)) && result.receiptItem.unitPrice !== listItem.estimatedPrice) {
            await ctx.db.patch(result.bestMatch.id as Id<"listItems">, { estimatedPrice: result.receiptItem.unitPrice, priceSource: "personal", priceConfidence: 0.95, updatedAt: now });
            listItemsUpdated++;
            totalUpdated++;
            const shop = mappingStore(receipt, result.receiptItem.name, result.receiptItem.unitPrice);
            if (shop) {
              await learnMapping(ctx, shop, result.receiptItem.name, result.bestMatch.name, result.bestMatch.category, result.receiptItem.unitPrice, userId);
              learned++;
            }
          }
        }
      }

      for (const item of items) {
        if (item.isChecked || item.priceOverride || item.priceSource === "manual" || matched.some(m => m.bestMatch?.id === item._id)) continue;
        const learnedMatch = await findLearnedMapping(ctx, receiptStoreId, item.name);
        if (learnedMatch && learnedMatch.confidence >= 60) {
          const receiptMatch = receiptItemsForMatching.find((ri) => canTakeLine(item, lineOf(ri)) && (isDuplicateItemName(learnedMatch.canonicalName, ri.name) || isDuplicateItemName(item.name, ri.name)));
          if (receiptMatch && receiptMatch.unitPrice !== item.estimatedPrice) {
            await ctx.db.patch(item._id, { estimatedPrice: receiptMatch.unitPrice, priceSource: "personal", priceConfidence: 0.9 * (learnedMatch.confidence / 100), updatedAt: now });
            listItemsUpdated++;
            totalUpdated++;
            continue;
          }
        }
        const matchingReceiptItem = receiptItemsForMatching.find((ri) => canTakeLine(item, lineOf(ri)) && isDuplicateItemName(item.name, ri.name));
        if (matchingReceiptItem && matchingReceiptItem.unitPrice !== item.estimatedPrice) {
          await ctx.db.patch(item._id, { estimatedPrice: matchingReceiptItem.unitPrice, priceSource: "personal", priceConfidence: 0.85, updatedAt: now });
          listItemsUpdated++;
          totalUpdated++;
        }
      }

      if (listItemsUpdated > 0) {
        await ctx.db.patch(list._id, { updatedAt: now });
        listsUpdated++;
      }
    }
    return { updated: totalUpdated, listsUpdated, learned };
}
