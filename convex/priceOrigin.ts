/** Where a list item's price was seen, and when. */

import { v } from "convex/values";
import { query } from "./_generated/server";
import { findSighting } from "./lib/priceSighting";
import { sizeLabel } from "./lib/sameSize";
import { getStoreInfoSafe, normalizeStoreName } from "./lib/storeNormalizer";
import { getUserListPermissions } from "./partners";
import { gatherEvidence } from "./priceEvidence";

export const forItem = query({
  args: { itemId: v.id("listItems") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique();
    const item = user && (await ctx.db.get(args.itemId));
    if (!user || !item || item.estimatedPrice === undefined) return null;
    const permissions = await getUserListPermissions(ctx, item.listId, user._id);
    if (!permissions.canView) return null;

    const list = await ctx.db.get(item.listId);
    const storeId = list?.storeName ? (normalizeStoreName(list.storeName) ?? undefined) : undefined;
    const size = sizeLabel(item.size, item.unit);
    const rows = await gatherEvidence(ctx, user, { name: item.name, size });
    const seen = findSighting({ price: item.estimatedPrice, size, storeId }, rows);
    if (!seen) return null;
    return { source: seen.source, date: seen.date, storeName: seen.storeId ? getStoreInfoSafe(seen.storeId)?.displayName : undefined };
  },
});
