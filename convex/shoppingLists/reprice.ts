/** Repricing of a list's items for a different store. */
import { receiptPrice } from "../lib/receiptPrice";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { parseSize } from "../lib/sizeUtils";

const SIZE_MATCH_TOLERANCE = 0.2;

export function findClosestSizeMatch(
  targetSize: string,
  availableSizes: { size: string; price: number }[]
): { size: string; price: number; isExact: boolean; percentDiff: number } | null {
  const targetParsed = parseSize(targetSize);
  if (!targetParsed) return null;

  let bestMatch: { size: string; price: number; isExact: boolean; percentDiff: number } | null = null;

  for (const available of availableSizes) {
    const availableParsed = parseSize(available.size);
    if (!availableParsed) continue;
    if (availableParsed.category !== targetParsed.category) continue;

    const diff = Math.abs(availableParsed.normalizedValue - targetParsed.normalizedValue);
    if (targetParsed.normalizedValue === 0) continue;
    const percentDiff = diff / targetParsed.normalizedValue;

    if (percentDiff <= SIZE_MATCH_TOLERANCE) {
      const isExact = percentDiff <= 0.01;
      if (!bestMatch || percentDiff < bestMatch.percentDiff) {
        bestMatch = { size: available.size, price: available.price, isExact, percentDiff };
      }
    }
  }
  return bestMatch;
}

export interface RepriceResult {
  updated: number;
  total: number;
  withoutPriceData: number;
  sizesChanged: number;
}

/**
 * Applies the new store's prices to unticked items whose price the user has not
 * typed. Does not change the list's store: the caller does that.
 */
export async function repriceListForStore(
  ctx: MutationCtx,
  list: Doc<"shoppingLists">,
  newStore: string
): Promise<RepriceResult> {
  const previousStore = list.normalizedStoreId ?? "unknown";
  const items = await ctx.db
    .query("listItems")
    .withIndex("by_list", (q) => q.eq("listId", list._id))
    .collect();

  // Batch-fetch all prices once per unique item name (avoids N+1)
  type SwitchPriceRow = Awaited<ReturnType<typeof ctx.db.get<"currentPrices">>> & {};
  const priceCache = new Map<string, SwitchPriceRow[]>();
  const uniqueNames = new Set(items.map((i) => i.name.toLowerCase().trim()));
  for (const normalizedName of uniqueNames) {
    const prices = await ctx.db
      .query("currentPrices")
      .withIndex("by_item", (q) => q.eq("normalizedName", normalizedName))
      .collect();
    // An AI guess is never a shop's price
    priceCache.set(normalizedName, prices.filter((p) => p.storeName !== "AI Estimate"));
  }

  /** The new shop has no price for it, so any receipt's price stands in. Shared
   * prices only: a list may have partners, and one's own history is private */
  const priceFromElsewhere = async (item: Doc<"listItems">) => {
    const found = await receiptPrice(ctx, { name: item.name, size: item.size, unit: item.unit, store: newStore });
    if (!found || found.price === item.estimatedPrice) return false;
    await ctx.db.patch(item._id, {
      estimatedPrice: found.price, priceSource: found.source, priceConfidence: found.confidence, updatedAt: Date.now(),
    });
    return true;
  };

  let updated = 0;
  let withoutPriceData = 0;
  let sizesChanged = 0;
  for (const item of items) {
    // Bought items keep what they cost; typed prices are the user's
    if (item.isChecked || item.priceOverride === true || item.priceSource === "manual") continue;
    const normalizedItemName = item.name.toLowerCase().trim();

    if (item.sizeOverride === true) {
      const allItemPrices = priceCache.get(normalizedItemName) ?? [];
      const storePrice = allItemPrices.find((p) =>
        (p.normalizedStoreId === newStore || p.storeName?.toLowerCase() === newStore) &&
        p.size === (item.size ?? "")
      );
      const priceForSize = storePrice ? (storePrice.averagePrice ?? storePrice.unitPrice) : null;
      if (priceForSize === null) {
        withoutPriceData++;
        if (await priceFromElsewhere(item)) updated++;
      } else {
        if (priceForSize !== item.estimatedPrice) updated++;
        await ctx.db.patch(item._id, { estimatedPrice: priceForSize, priceSource: "crowdsourced", updatedAt: Date.now() });
      }
      continue;
    }

    const isSwitchingBackToOriginal = item.originalSize && previousStore !== newStore;
    let targetSize = isSwitchingBackToOriginal ? item.originalSize! : (item.size ?? "");

    const prices = priceCache.get(normalizedItemName) ?? [];

    const storePrices = prices.filter(
      (p) => p.normalizedStoreId === newStore || p.storeName?.toLowerCase() === newStore
    );

    if (storePrices.length === 0) {
      withoutPriceData++;
      if (await priceFromElsewhere(item)) updated++;
      continue;
    }

    const availableSizes = storePrices.map((p) => ({
      size: p.size ?? "",
      price: p.averagePrice ?? p.unitPrice,
      unit: p.unit,
    }));

    let matchedSize: string | null = null;
    let matchedPrice: number | null = null;
    let sizeChanged = false;

    if (targetSize) {
      const exactMatch = availableSizes.find((s) => s.size === targetSize);
      if (exactMatch) {
        matchedSize = exactMatch.size;
        matchedPrice = exactMatch.price;
      } else {
        const sizeMatch = findClosestSizeMatch(targetSize, availableSizes);
        if (sizeMatch) {
          matchedSize = sizeMatch.size;
          matchedPrice = sizeMatch.price;
          sizeChanged = !sizeMatch.isExact;
        }
      }
    }

    // An item with no size takes the store's lowest price, but gains no size
    if (!targetSize) matchedPrice = Math.min(...availableSizes.map((s) => s.price));

    // No comparable size there: leave the size alone rather than guess one
    if (matchedPrice === null) {
      withoutPriceData++;
      if (await priceFromElsewhere(item)) updated++;
      continue;
    }

    const updates: Record<string, unknown> = { updatedAt: Date.now() };
    if (matchedPrice !== null) {
      if (matchedPrice !== item.estimatedPrice) updated++;
      updates.estimatedPrice = matchedPrice;
      updates.priceSource = "crowdsourced";
    }
    if (sizeChanged && matchedSize) {
      if (!item.originalSize) updates.originalSize = item.size;
      updates.size = matchedSize;
      const unit = availableSizes.find((s) => s.size === matchedSize)?.unit
        ?? cleanItemForStorage(item.name, matchedSize).unit;
      updates.unit = unit;
      sizesChanged++;
    } else if (isSwitchingBackToOriginal && item.originalSize) {
      updates.size = item.originalSize;
      const unit = cleanItemForStorage(item.name, item.originalSize).unit;
      if (unit) updates.unit = unit;
      updates.originalSize = undefined;
    }

    if (Object.keys(updates).length > 1) await ctx.db.patch(item._id, updates);
  }

  return { updated, total: items.length, withoutPriceData, sizesChanged };
}
