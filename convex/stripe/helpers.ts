import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";

export const getUserByClerkId = internalQuery({
  args: { clerkId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("users")
      .withIndex("by_clerk_id", q => q.eq("clerkId", args.clerkId))
      .unique();
  },
});

export const getSubscriptionByUser = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("subscriptions")
      .withIndex("by_user", q => q.eq("userId", args.userId))
      .order("desc")
      .first();
  },
});

/**
 * Cancel a free trial that has no Stripe subscription behind it. There is
 * nothing to cancel in Stripe, so mark it cancelled locally and trim the pantry
 * to the free-tier cap (same as a paid user who downgrades).
 */
export const cancelTrialSubscription = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args): Promise<{ cancelled: boolean }> => {
    const sub = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", q => q.eq("userId", args.userId))
      .order("desc")
      .first();
    if (!sub || sub.status !== "trial" || sub.stripeSubscriptionId) {
      return { cancelled: false };
    }

    await ctx.db.patch(sub._id, { status: "cancelled", updatedAt: Date.now() });
    await ctx.runMutation(internal.pantry.lifecycle.prunePantryOnDowngrade, {
      userId: args.userId,
    });
    return { cancelled: true };
  },
});

export const cleanupOldWebhooks = internalMutation({
  handler: async (ctx) => {
    const ninetyDaysAgo = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const oldWebhooks = await ctx.db
      .query("processedWebhooks")
      .withIndex("by_processed_at", q => q.lt("processedAt", ninetyDaysAgo))
      .collect();

    for (const webhook of oldWebhooks) {
      await ctx.db.delete(webhook._id);
    }

    return { deleted: oldWebhooks.length };
  },
});
