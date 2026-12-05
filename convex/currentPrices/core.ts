import { v } from "convex/values";
import { query, mutation, internalMutation } from "../_generated/server";
import { toGroceryTitleCase } from "../lib/titleCase";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { shareReceiptPrices } from "../receipts/share";

const TWELVE_MONTHS_MS = 365 * 24 * 60 * 60 * 1000;

export const pruneStale = internalMutation({
  args: {},
  handler: async (ctx) => {
    const twelveMonthsAgo = Date.now() - TWELVE_MONTHS_MS;
    const stalePrices = await ctx.db
      .query("currentPrices")
      .withIndex("by_updated", (q) => q.lt("updatedAt", twelveMonthsAgo))
      .take(500);

    let deletedCount = 0;
    for (const price of stalePrices) {
      await ctx.db.delete(price._id);
      deletedCount++;
    }
    return { deleted: deletedCount };
  },
});

export const upsertFromReceipt = mutation({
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

    // Saving the receipt normally shares it already; this never counts it again
    const upsertCount = await shareReceiptPrices(ctx, args.receiptId);
    return { upsertCount, variantsDiscovered: 0 };
  },
});

export const upsertAIEstimate = internalMutation({
  args: {
    normalizedName: v.string(),
    itemName: v.string(),
    unitPrice: v.number(),
    userId: v.id("users"),
    size: v.optional(v.string()),
    unit: v.optional(v.string()),
    variantName: v.optional(v.string()),
    confidence: v.optional(v.number()),
    storeId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const storeName = "AI Estimate";

    // Canonicalise before write — Rule #13. AI-estimated rows previously
    // bypassed the parser and could land with bare-number sizes like "250"
    // (missing unit) or unit="each", polluting the price cache.
    const cleaned = cleanItemForStorage(args.itemName, args.size, args.unit);
    const canonicalSizeUnit =
      cleaned.size && cleaned.unit
        ? { size: cleaned.size, unit: cleaned.unit }
        : {};

    const cached = await ctx.db.query("currentPrices").withIndex("by_item_store", (q) => q.eq("normalizedName", args.normalizedName).eq("storeName", storeName)).order("desc").take(300);
    const existing = cached.find((row) => row.size === canonicalSizeUnit.size && row.estimateStoreId === args.storeId);

    if (existing) {
      await ctx.db.patch(existing._id, {
        unitPrice: args.unitPrice,
        averagePrice: args.unitPrice,
        // AI estimate rows have a single estimated price per update, so
        // min/max should track unitPrice too. Previous patch omitted these
        // which let them drift from the current estimate over time.
        minPrice: args.unitPrice,
        maxPrice: args.unitPrice,
        confidence: args.confidence ?? 0.05,
        updatedAt: now,
        ...canonicalSizeUnit,
        ...(args.variantName && { variantName: args.variantName }),
      });
      return existing._id;
    }

    return await ctx.db.insert("currentPrices", {
      normalizedName: args.normalizedName,
      itemName: toGroceryTitleCase(args.itemName),
      storeName,
      unitPrice: args.unitPrice,
      averagePrice: args.unitPrice,
      reportCount: 0,
      ...(args.storeId && { estimateStoreId: args.storeId }),
      confidence: args.confidence ?? 0.05,
      lastSeenDate: now,
      lastReportedBy: args.userId,
      updatedAt: now,
      ...canonicalSizeUnit,
      ...(args.variantName && { variantName: args.variantName }),
    });
  },
});

export const getByItemName = query({
  args: { normalizedName: v.string() },
  handler: async (ctx, args) => {
    // Require authentication to prevent bulk scraping of price data
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    return await ctx.db
      .query("currentPrices")
      .withIndex("by_item", (q) => q.eq("normalizedName", args.normalizedName))
      .collect();
  },
});
