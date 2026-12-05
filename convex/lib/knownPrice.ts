/** A price someone actually paid, to use in place of the AI's guess on a product scan. */

import { v } from "convex/values";
import { ActionCtx, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { isDuplicateItem } from "./fuzzyMatch";

const RECENT = 300;

export const find = internalQuery({
  args: { clerkId: v.string(), name: v.string(), size: v.optional(v.string()) },
  handler: async (ctx, { clerkId, name, size }): Promise<number | null> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return null;

    // What this user last paid, from their own receipts
    const own = await ctx.db.query("priceHistory").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(RECENT);
    const paid = own
      .filter((row) => row.unitPrice > 0 && isDuplicateItem(name, size, row.itemName, row.size))
      .sort((a, b) => b.purchaseDate - a.purchaseDate)[0];
    if (paid) return paid.unitPrice;

    // Otherwise the latest price from anyone's receipt. Rows with no reports are estimates
    const shared = await ctx.db.query("currentPrices").withIndex("by_item", (q) => q.eq("normalizedName", name.toLowerCase().trim())).take(RECENT);
    const seen = shared
      .filter((row) => row.reportCount > 0 && row.unitPrice > 0 && isDuplicateItem(name, size, row.itemName, row.size))
      .sort((a, b) => b.lastSeenDate - a.lastSeenDate)[0];
    return seen ? seen.unitPrice : null;
  },
});

/** The return type is written out so the calling action does not take its type from itself. */
export async function knownPrice(ctx: ActionCtx, name: string, size?: string): Promise<number | undefined> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return undefined;
  const price: number | null = await ctx.runQuery(internal.lib.knownPrice.find, { clerkId: identity.subject, name, size });
  return price ?? undefined;
}
