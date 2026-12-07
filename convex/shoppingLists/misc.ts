import { v } from "convex/values";
import { sizeFit } from "../lib/sameSize";
import { mutation, query } from "../_generated/server";
import {
  requireUser,
  optionalUser,
  requireEditableList,
} from "./helpers";
import {
  getAllStores,
  getStoreInfoSafe,
} from "../lib/storeNormalizer";
import { findClosestSizeMatch, repriceListForStore } from "./reprice";
import { getUserListPermissions } from "../partners";

export const compareListAcrossStores = query({
  args: { listId: v.id("shoppingLists") },
  handler: async (ctx, args) => {
    const user = await optionalUser(ctx);
    if (!user) return null;

    const list = await ctx.db.get(args.listId);
    if (!list) return null;

    if (list.userId !== user._id) {
      const partner = await ctx.db
        .query("listPartners")
        .withIndex("by_list_user", (q) =>
          q.eq("listId", args.listId).eq("userId", user._id)
        )
        .unique();
      if (!partner || (partner.status !== "accepted" && partner.status !== "pending")) {
        return null;
      }
    }

    const currentStoreId = list.normalizedStoreId ?? null;
    const items = await ctx.db
      .query("listItems")
      .withIndex("by_list", (q) => q.eq("listId", args.listId))
      .collect();

    if (items.length === 0) return { currentStore: currentStoreId ?? "unknown", currentTotal: 0, alternatives: [] };

    const currentTotal = items.reduce((sum, item) => sum + (item.estimatedPrice ?? 0) * item.quantity, 0);
    const allStores = getAllStores();
    const userFavorites = user.storePreferences?.favorites ?? [];
    const storesToCompare: string[] = [];

    for (const storeId of userFavorites) {
      if (storeId !== currentStoreId && !storesToCompare.includes(storeId)) {
        storesToCompare.push(storeId);
      }
    }

    for (const store of allStores) {
      if (storesToCompare.length >= 5) break;
      if (store.id !== currentStoreId && !storesToCompare.includes(store.id)) {
        storesToCompare.push(store.id);
      }
    }

    // Batch-fetch all prices once per item (not per item × per store)
    type PriceRow = Awaited<ReturnType<typeof ctx.db.get<"currentPrices">>> & {};
    const pricesByItem = new Map<string, PriceRow[]>();
    const uniqueItemNames = new Set(items.map((i) => i.name.toLowerCase().trim()));
    for (const normalizedName of uniqueItemNames) {
      const prices = await ctx.db
        .query("currentPrices")
        .withIndex("by_item", (q) => q.eq("normalizedName", normalizedName))
        .collect();
      // An AI guess is never a shop's price
      pricesByItem.set(normalizedName, prices.filter((p) => p.storeName !== "AI Estimate"));
    }

    const alternatives = storesToCompare.map((storeId) => {
      const storeInfo = getStoreInfoSafe(storeId);
      if (!storeInfo) return null;

      let storeTotal = 0;
      for (const item of items) {
        const normalizedItemName = item.name.toLowerCase().trim();
        if ((item.priceOverride || item.priceSource === "manual") && item.estimatedPrice) {
          storeTotal += item.estimatedPrice * item.quantity;
          continue;
        }

        const allPrices = pricesByItem.get(normalizedItemName) ?? [];
        const storePrices = allPrices.filter(
          (p) => p.normalizedStoreId === storeId || p.storeName?.toLowerCase() === storeId
        );

        if (storePrices.length === 0) {
          if (item.estimatedPrice) storeTotal += item.estimatedPrice * item.quantity;
          continue;
        }

        const availableSizes = storePrices.map((p) => ({
          size: p.size ?? "",
          price: p.averagePrice ?? p.unitPrice,
        }));

        const itemSize = item.size ?? "";
        let matchedPrice: number | null = null;

        if (itemSize) {
          const sizeMatch = findClosestSizeMatch(itemSize, availableSizes);
          if (sizeMatch) matchedPrice = sizeMatch.price;
        }

        if (matchedPrice === null) {
          const exactMatch = storePrices.find((p) => p.size === itemSize);
          if (exactMatch) matchedPrice = exactMatch.averagePrice ?? exactMatch.unitPrice;
          else {
            // A different size is never the price; a line with no size is
            const usable = storePrices.filter((p) => sizeFit(item.size, item.unit, p) !== "wrong");
            if (usable.length > 0) matchedPrice = Math.min(...usable.map((p) => p.averagePrice ?? p.unitPrice));
          }
        }

        if (matchedPrice !== null) storeTotal += matchedPrice * item.quantity;
        else if (item.estimatedPrice) storeTotal += item.estimatedPrice * item.quantity;
      }

      return {
        store: storeId,
        storeDisplayName: storeInfo.displayName,
        storeColor: storeInfo.color,
        total: Math.round(storeTotal * 100) / 100,
        savings: Math.round((currentTotal - storeTotal) * 100) / 100,
      };
    });

    return {
      currentStore: currentStoreId ?? "unknown",
      currentStoreDisplayName: getStoreInfoSafe(currentStoreId || "")?.displayName ?? list.storeName ?? "Unknown Store",
      currentTotal: Math.round(currentTotal * 100) / 100,
      alternatives: alternatives.filter((alt) => alt !== null).sort((a, b) => b!.savings - a!.savings),
    };
  },
});

export const switchStore = mutation({
  args: { listId: v.id("shoppingLists"), newStore: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const list = await ctx.db.get(args.listId);
    if (!list) throw new Error("List not found");
    requireEditableList(list);

    const perms = await getUserListPermissions(ctx, args.listId, user._id);
    if (!perms.canEdit) throw new Error("Unauthorized");

    const newStoreInfo = getStoreInfoSafe(args.newStore);
    if (!newStoreInfo) throw new Error(`Invalid store: ${args.newStore}`);

    const repriced = await repriceListForStore(ctx, list, args.newStore);

    await ctx.db.patch(args.listId, {
      normalizedStoreId: args.newStore,
      storeName: newStoreInfo.displayName,
      updatedAt: Date.now(),
    });

    return { success: true, ...repriced };
  },
});

/**
 * Active-tab "ready to go" stats — shown on the Lists tab above active lists.
 *
 * Returns this week's budget usage aggregated from completed trips in the
 * last 7 days. Single responsibility keeps the query cheap: only touches
 * `shoppingLists` by a user index.
 */
export const getActiveListsStats = query({
  args: {},
  handler: async (ctx) => {
    const user = await optionalUser(ctx);
    if (!user) return null;

    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

    const allLists = await ctx.db
      .query("shoppingLists")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();

    let weekBudget = 0;
    let weekSpent = 0;
    for (const list of allLists) {
      if (list.status !== "completed") continue;
      if (!list.completedAt || list.completedAt < weekAgo) continue;
      if (list.budget && list.budget > 0) weekBudget += list.budget;
      if (list.actualTotal && list.actualTotal > 0) weekSpent += list.actualTotal;
    }

    return {
      weekBudget: Math.round(weekBudget * 100) / 100,
      weekSpent: Math.round(weekSpent * 100) / 100,
      weekRemaining: Math.round((weekBudget - weekSpent) * 100) / 100,
      hasWeekBudget: weekBudget > 0,
    };
  },
});
