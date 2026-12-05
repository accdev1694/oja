/** A price someone actually paid, to use in place of the AI's guess on a product scan. */

import { v } from "convex/values";
import { ActionCtx, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { normalizeItemName } from "./fuzzyMatch";
import { isSameSize, sizeLabel } from "./sameSize";

const RECENT = 300;

const words = (text: string) =>
  [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normalizeItemName))].sort().join(" ");

interface Product {
  name: string;
  brand?: string;
  size?: string;
}

/**
 * Strict on purpose: a wrong "real" price is worse than a guess. The same words in
 * any order, the brand included, and the same printed size. Loose goods have no
 * size, so a per-kilo rate is never offered as the price of an item.
 */
function isSameProduct(scan: Product, row: { itemName: string; size?: string; unit?: string }) {
  const size = sizeLabel(row.size, row.unit);
  if (!scan.size || !size || !isSameSize(scan.size, size)) return false;
  return words(row.itemName) === words(`${scan.name} ${scan.brand ?? ""}`);
}

export const find = internalQuery({
  args: { clerkId: v.string(), name: v.string(), brand: v.optional(v.string()), size: v.optional(v.string()) },
  handler: async (ctx, { clerkId, ...scan }): Promise<number | null> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return null;

    // What this user last paid, from their own receipts
    const own = await ctx.db.query("priceHistory").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(RECENT);
    const paid = own
      .filter((row) => row.unitPrice > 0 && isSameProduct(scan, row))
      .sort((a, b) => b.purchaseDate - a.purchaseDate)[0];
    if (paid) return paid.unitPrice;

    // Otherwise the latest price from anyone's receipt. Rows with no reports are estimates
    const shared = await ctx.db.query("currentPrices").withIndex("by_item", (q) => q.eq("normalizedName", scan.name.toLowerCase().trim())).take(RECENT);
    const seen = shared
      .filter((row) => row.reportCount > 0 && row.unitPrice > 0 && isSameProduct(scan, row))
      .sort((a, b) => b.lastSeenDate - a.lastSeenDate)[0];
    return seen ? seen.unitPrice : null;
  },
});

/** The return type is written out so the calling action does not take its type from itself. */
export async function knownPrice(ctx: ActionCtx, scan: Product): Promise<number | undefined> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return undefined;
  const price: number | null = await ctx.runQuery(internal.lib.knownPrice.find, { clerkId: identity.subject, ...scan });
  return price ?? undefined;
}
