import { v } from "convex/values";
import { query, mutation, internalMutation } from "../_generated/server";
import { normalizeStoreName } from "../lib/storeNormalizer";
import { pricesCanBeShared, sharedLines } from "../receipts/trust";
import { computeConfidence, computeWeightedAverage } from "../lib/priceValidator";
import { isValidProductName } from "../lib/communityHelpers";
import { toGroceryTitleCase } from "../lib/titleCase";
import { cleanItemForStorage } from "../lib/itemNameParser";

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

    if (!pricesCanBeShared(receipt)) return { upsertCount: 0, variantsDiscovered: 0 };

    const now = Date.now();
    let upsertCount = 0;
    let variantsDiscovered = 0;
    const normalizedStoreId = normalizeStoreName(receipt.storeName);
    const region = user.postcodePrefix || user.country || "UK";

    for (const item of sharedLines(receipt, receipt.items)) {

      // cleanItemForStorage is MANDATORY (CLAUDE.md rule #13): it canonicalises
      // bare-number sizes like "250" + "g" → "250g" so downstream writes never
      // store a size field that means nothing on its own. Hoisted above the
      // price upsert so currentPrices rows also get canonical size/unit —
      // previously only the itemVariants write used the cleaned pair.
      const cleanedVariant = cleanItemForStorage(item.name, item.size, item.unit);
      const normalizedName = cleanedVariant.name.toLowerCase().trim();
      const canonicalSizeUnit =
        cleanedVariant.size && cleanedVariant.unit
          ? { size: cleanedVariant.size, unit: cleanedVariant.unit }
          : {};

      const existing = await ctx.db
        .query("currentPrices")
        .withIndex("by_item_store_region", (q) =>
          q.eq("normalizedName", normalizedName).eq("storeName", receipt.storeName).eq("region", region)
        )
        .first();

      const daysSinceReceipt = Math.max(0, (now - receipt.purchaseDate) / (1000 * 60 * 60 * 24));

      // Saving the receipt has already recorded this sighting, so do not count it twice
      const counted = existing?.lastReportedBy === user._id && existing.lastSeenDate === receipt.purchaseDate && existing.unitPrice === item.unitPrice;
      if (existing) {
        if (!counted && receipt.purchaseDate >= existing.lastSeenDate) {
          const newReportCount = existing.reportCount + 1;
          const confidence = computeConfidence(newReportCount, daysSinceReceipt);

          await ctx.db.patch(existing._id, {
            unitPrice: item.unitPrice,
            itemName: toGroceryTitleCase(item.name),
            ...canonicalSizeUnit,
            ...(normalizedStoreId && { normalizedStoreId }),
            region,
            minPrice: existing.minPrice !== undefined ? Math.min(existing.minPrice, item.unitPrice) : item.unitPrice,
            maxPrice: existing.maxPrice !== undefined ? Math.max(existing.maxPrice, item.unitPrice) : item.unitPrice,
            averagePrice: existing.averagePrice !== undefined
              ? computeWeightedAverage(existing.averagePrice, existing.reportCount, item.unitPrice, daysSinceReceipt)
              : item.unitPrice,
            confidence,
            lastSeenDate: receipt.purchaseDate,
            reportCount: newReportCount,
            lastReportedBy: user._id,
            updatedAt: now,
          });
          upsertCount++;
        }
      } else {
        const confidence = computeConfidence(1, daysSinceReceipt);
        await ctx.db.insert("currentPrices", {
          normalizedName,
          itemName: toGroceryTitleCase(item.name),
          storeName: receipt.storeName,
          ...(normalizedStoreId && { normalizedStoreId }),
          region,
          ...canonicalSizeUnit,
          unitPrice: item.unitPrice,
          averagePrice: item.unitPrice,
          minPrice: item.unitPrice,
          maxPrice: item.unitPrice,
          confidence,
          lastSeenDate: receipt.purchaseDate,
          reportCount: 1,
          lastReportedBy: user._id,
          updatedAt: now,
        });
        upsertCount++;
      }

      // Variant discovery / Bracket matching logic could be extracted further if needed
      // Keeping it here for now as part of the core upsert flow.
      if (cleanedVariant.size && cleanedVariant.unit) {
        const baseItem = normalizedName.replace(/\d+\s*(ml|l|g|kg|pt|pint|pints|pack|oz|lb)\b/gi, "").replace(/\s+/g, " ").trim();
        const existingVariants = await ctx.db.query("itemVariants").withIndex("by_base_item", (q) => q.eq("baseItem", baseItem || normalizedName)).collect();
        const isDuplicate = existingVariants.some((v) => v.variantName.toLowerCase() === cleanedVariant.name.toLowerCase());

        if (!isDuplicate) {
          if (isValidProductName(cleanedVariant.name)) {
            await ctx.db.insert("itemVariants", {
              baseItem: baseItem || normalizedName,
              variantName: toGroceryTitleCase(cleanedVariant.name),
              size: cleanedVariant.size,
              unit: cleanedVariant.unit,
              category: item.category || "Other",
              source: "receipt_discovered",
              scanCount: 1,
              userCount: 1,
              lastSeenAt: now,
            });
            variantsDiscovered++;
          }
        } else {
          const matchingVariant = existingVariants.find((v) => v.variantName.toLowerCase() === cleanedVariant.name.toLowerCase());
          if (matchingVariant) {
            await ctx.db.patch(matchingVariant._id, {
              scanCount: (matchingVariant.scanCount ?? 0) + 1,
              userCount: (matchingVariant.userCount ?? 0) + 1,
              lastSeenAt: now,
            });
          }
        }
      }
    }
    return { upsertCount, variantsDiscovered };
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

    const existing = await ctx.db.query("currentPrices").withIndex("by_item_store", (q) => q.eq("normalizedName", args.normalizedName).eq("storeName", storeName)).first();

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
