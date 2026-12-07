/** A price someone actually paid, to use in place of the AI's guess on a product scan. */

import { v } from "convex/values";
import { ActionCtx, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { productWords, SIZE_IN_NAME } from "./productWords";
import { nameKeys } from "../priceEvidence";
import { isSameSize, sizeLabel } from "./sameSize";
import type { ScanPriceSource } from "./priceSource";

const RECENT = 300;

export interface Paid {
  price: number;
  /** "personal" only when it is from this user's own receipt */
  source: Exclude<ScanPriceSource, "ai">;
}

interface Product {
  name: string;
  brand?: string;
  size?: string;
}

/**
 * The same words in any order, the brand included. A line printed with another
 * size is a different product; one with no size counts as this item's price.
 */
function isSameProduct(scan: Product, row: { itemName: string; size?: string; unit?: string }) {
  const size = sizeLabel(row.size, row.unit);
  if (size && (!scan.size || !isSameSize(scan.size, size))) return false;
  // A size printed in the name must agree with the size scanned
  const named = row.itemName.match(SIZE_IN_NAME);
  if (named?.some((n) => !scan.size || !isSameSize(scan.size, n))) return false;
  return productWords(row.itemName) === productWords(`${scan.name} ${scan.brand ?? ""}`);
}

/** A line printed with this size is a better match than one with none. */
const sized = (row: { size?: string; unit?: string }) => (sizeLabel(row.size, row.unit) ? 1 : 0);

export const find = internalQuery({
  args: { clerkId: v.string(), name: v.string(), brand: v.optional(v.string()), size: v.optional(v.string()) },
  handler: async (ctx, { clerkId, ...scan }): Promise<Paid | null> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return null;

    // What this user last paid, from their own receipts
    const own = await ctx.db.query("priceHistory").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(RECENT);
    const paid = own
      .filter((row) => row.unitPrice > 0 && isSameProduct(scan, row))
      .sort((a, b) => sized(b) - sized(a) || b.purchaseDate - a.purchaseDate)[0];
    if (paid) return { price: paid.unitPrice, source: "personal" };

    // Otherwise the latest price from anyone's receipt. Rows with no reports are estimates
    const shared = [];
    for (const key of nameKeys(scan.name, scan.brand, scan.size)) {
      shared.push(...(await ctx.db.query("currentPrices").withIndex("by_item", (q) => q.eq("normalizedName", key)).take(RECENT)));
    }
    const seen = shared
      .filter((row) => row.reportCount > 0 && row.unitPrice > 0 && isSameProduct(scan, row))
      .sort((a, b) => sized(b) - sized(a) || b.lastSeenDate - a.lastSeenDate)[0];
    return seen ? { price: seen.unitPrice, source: "crowdsourced" } : null;
  },
});

/** The return type is written out so the calling action does not take its type from itself. */
export async function knownPrice(ctx: ActionCtx, scan: Product): Promise<Paid | undefined> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return undefined;
  const paid: Paid | null = await ctx.runQuery(internal.lib.knownPrice.find, { clerkId: identity.subject, ...scan });
  return paid ?? undefined;
}
