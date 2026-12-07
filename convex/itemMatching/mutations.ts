/**
 * Item Matching Mutations
 *
 * Handles the user confirmation flow for receipt-product matching.
 */

import { v } from "convex/values";
import { mutation } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { learnMapping } from "../lib/itemMatcher";
import { mappingStore } from "../receipts/trust";
import { matchReceipt } from "./process";

// ─────────────────────────────────────────────────────────────────────────────
// Mutations
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Process a receipt and create pending matches for unmatched items.
 * Called after receipt confirmation to identify items needing user input.
 */
export const processReceiptMatching = mutation({
  args: {
    receiptId: v.id("receipts"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) throw new Error("User not found");

    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt || receipt.userId !== user._id) {
      throw new Error("Receipt not found or unauthorized");
    }

    // The server teaches the mappings when the receipt is first learned
    return await matchReceipt(ctx, user._id, receipt, !receipt.learnedAt);
  },
});

/**
 * Confirm a pending match.
 * User confirms that a receipt item matches a specific candidate.
 */
export const confirmMatch = mutation({
  args: {
    pendingMatchId: v.id("pendingItemMatches"),
    matchType: v.union(
      v.literal("list_item"),
      v.literal("pantry_item"),
      v.literal("new_item")
    ),
    itemId: v.optional(v.string()),
    canonicalName: v.string(),
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) throw new Error("User not found");

    const pendingMatch = await ctx.db.get(args.pendingMatchId);
    if (!pendingMatch || pendingMatch.userId !== user._id) {
      throw new Error("Pending match not found or unauthorized");
    }

    // A match is answered once; answering again would repeat what it taught
    if (pendingMatch.status !== "pending") return { success: true };

    const receipt = await ctx.db.get(pendingMatch.receiptId);
    if (!receipt) throw new Error("Receipt not found");

    const now = Date.now();

    // Learn this mapping
    const shop = mappingStore(receipt, pendingMatch.receiptItemName, pendingMatch.receiptItemPrice);
    if (shop) {
      await learnMapping(
        ctx,
        shop,
        pendingMatch.receiptItemName,
        args.canonicalName,
        args.category,
        pendingMatch.receiptItemPrice,
        user._id
      );
    }

    // Update the matched item's price
    if (args.matchType === "list_item" && args.itemId) {
      const listItemId = ctx.db.normalizeId("listItems", args.itemId);
      if (listItemId) {
        const listItem = await ctx.db.get(listItemId);
        if (listItem) {
          await ctx.db.patch(listItemId, {
            estimatedPrice: pendingMatch.receiptItemPrice,
            priceSource: "personal",
            priceConfidence: 0.95,
            updatedAt: now,
          });
        }
      }
    } else if (args.matchType === "pantry_item" && args.itemId) {
      const pantryItemId = ctx.db.normalizeId("pantryItems", args.itemId);
      if (pantryItemId) {
        const pantryItem = await ctx.db.get(pantryItemId);
        if (pantryItem) {
          await ctx.db.patch(pantryItemId, {
            lastPrice: pendingMatch.receiptItemPrice,
            priceSource: "receipt",
            updatedAt: now,
          });
        }
      }
    }

    // Mark as confirmed
    await ctx.db.patch(args.pendingMatchId, {
      status: "confirmed",
      confirmedMatch: {
        type: args.matchType,
        itemId: args.itemId,
        canonicalName: args.canonicalName,
      },
      resolvedAt: now,
    });

    return { success: true };
  },
});

/**
 * Skip a pending match (user doesn't want to match it).
 */
export const skipMatch = mutation({
  args: {
    pendingMatchId: v.id("pendingItemMatches"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) throw new Error("User not found");

    const pendingMatch = await ctx.db.get(args.pendingMatchId);
    if (!pendingMatch || pendingMatch.userId !== user._id) {
      throw new Error("Pending match not found or unauthorized");
    }

    await ctx.db.patch(args.pendingMatchId, {
      status: "skipped",
      resolvedAt: Date.now(),
    });

    return { success: true };
  },
});

/**
 * Mark a pending match as "no match" (receipt item has no corresponding product).
 */
export const markNoMatch = mutation({
  args: {
    pendingMatchId: v.id("pendingItemMatches"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) throw new Error("User not found");

    const pendingMatch = await ctx.db.get(args.pendingMatchId);
    if (!pendingMatch || pendingMatch.userId !== user._id) {
      throw new Error("Pending match not found or unauthorized");
    }

    await ctx.db.patch(args.pendingMatchId, {
      status: "no_match",
      resolvedAt: Date.now(),
    });

    return { success: true };
  },
});

/**
 * Bulk resolve all pending matches for a receipt (skip all).
 */
export const skipAllPendingMatches = mutation({
  args: {
    receiptId: v.id("receipts"),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) throw new Error("User not found");

    const pending = await ctx.db
      .query("pendingItemMatches")
      .withIndex("by_receipt", (q) => q.eq("receiptId", args.receiptId))
      .filter((q) => q.eq(q.field("status"), "pending"))
      .collect();

    const now = Date.now();
    for (const match of pending) {
      if (match.userId === user._id) {
        await ctx.db.patch(match._id, {
          status: "skipped",
          resolvedAt: now,
        });
      }
    }

    return { skipped: pending.length };
  },
});
