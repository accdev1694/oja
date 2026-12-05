import { action } from "../_generated/server";
import { api } from "../_generated/api";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import {
  smartGenerateInstrumented,
  stripCodeBlocks,
  enforceGeminiQuota,
  GeminiQuotaExhaustedError,
} from "./shared";
import { toGroceryTitleCase } from "../lib/titleCase";
import { normalizeCategory } from "../lib/categoryNormalizer";
import { chunk, parseJsonArray, runJsonBatches, trackBatchUsage } from "./batches";
import { isSameSize, sizeLabel } from "../lib/sameSize";

const VARIANT_BATCH_SIZE = 10;

interface ParsedVariant {
  baseItem: string;
  variantName: string;
  size: string;
  unit: string;
  category: string;
  estimatedPrice?: number;
}

export const generateItemVariants = action({
  args: {
    items: v.array(
      v.object({
        name: v.string(),
        category: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    if (args.items.length === 0 || !(await ctx.auth.getUserIdentity())) return [];

    // Check per-user monthly cap
    const usageCheck = await ctx.runQuery(api.aiUsage.canUseFeature, { feature: "item_variants" });
    if (!usageCheck.allowed) return [];

    // Enforce Gemini free tier RPD quota
    try {
      await enforceGeminiQuota(ctx);
    } catch (e) {
      if (e instanceof GeminiQuotaExhaustedError) return [];
      throw e;
    }

    function buildPrompt(items: { name: string; category: string }[]) {
      return `You are a UK grocery expert. For each item below, generate the 3-5 most common size variants that shoppers would find in UK supermarkets.
Items:
${items.map((i) => `- ${i.name} (${i.category})`).join("\n")}
For each item, return variants with realistic current GBP prices.
Return ONLY valid JSON array:
[{"baseItem": "...", "variantName": "...", "size": "...", "unit": "...", "category": "...", "estimatedPrice": 1.15}, ...]`;
    }

    function parseVariantResponse(text: string) {
      return parseJsonArray(stripCodeBlocks(text))
        .filter((v) =>
          [v.baseItem, v.variantName, v.size, v.unit, v.category].every((f) => typeof f === "string" && f !== "")
        )
        .map((v) => ({
          baseItem: String(v.baseItem).toLowerCase().trim(),
          variantName: String(v.variantName),
          size: String(v.size),
          unit: String(v.unit),
          category: String(v.category),
          source: "ai_seeded" as const,
          estimatedPrice: typeof v.estimatedPrice === "number" ? v.estimatedPrice : undefined,
        }));
    }

    const { items: variants, metrics } = await runJsonBatches(
      chunk(args.items, VARIANT_BATCH_SIZE),
      async (batch) => {
        const { result, metrics } = await smartGenerateInstrumented(buildPrompt(batch), "generateItemVariants", {
          temperature: 0.5,
          maxTokens: 8000,
          json: true,
        });
        return { result: parseVariantResponse(result), metrics };
      },
      2
    );

    try {
      if (metrics.length > 0) {
        await trackBatchUsage(ctx, "item_variants", metrics);
      } else {
        await ctx.runMutation(api.aiUsage.trackAICallError, { feature: "item_variants" });
      }
    } catch (trackErr) {
      console.error("[item variants] Failed to track AI usage:", trackErr);
    }

    // Saved here with their estimates: prices the app sends back are not accepted
    if (variants.length > 0) await ctx.runMutation(internal.itemVariants.bulkUpsertSeeded, { variants });

    return variants;
  },
});

export const estimateItemPrice = action({
  args: {
    itemName: v.string(),
    storeName: v.optional(v.string()),
    postcodePrefix: v.optional(v.string()),
    size: v.optional(v.string()),
    unit: v.optional(v.string()),
    // Ignored: sent by older installed builds. Remove after one release.
    userId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // The caller is whoever is signed in, never a client-supplied id
    const user: { _id: Id<"users"> } | null = await ctx.runQuery(api.users.getCurrent, {});
    if (!user) return null;

    const rateLimit = await ctx.runMutation(api.aiUsage.checkRateLimit, { feature: "ai_estimation" });
    if (!rateLimit.allowed) return null;

    // Check per-user monthly cap
    const usageCheck = await ctx.runQuery(api.aiUsage.canUseFeature, { feature: "price_estimate" });
    if (!usageCheck.allowed) return null;

    // Enforce Gemini free tier RPD quota
    try {
      await enforceGeminiQuota(ctx);
    } catch (e) {
      if (e instanceof GeminiQuotaExhaustedError) return null;
      throw e;
    }

    const normalizedName = args.itemName.toLowerCase().trim();

    // Fetch crowdsourced price context
    let contextBlock = "";
    let isAnchored = false;
    try {
      const crowdPrices = await ctx.runQuery(api.currentPrices.getByItemName, {
        normalizedName,
      });

      const variants = await ctx.runQuery(api.itemVariants.getByBaseItem, {
        baseItem: normalizedName,
      });

      // Filter to store-specific prices if store provided
      const relevant = args.storeName
        ? crowdPrices.filter(
            (p) =>
              p.storeName?.toLowerCase() === args.storeName?.toLowerCase() ||
              p.normalizedStoreId === args.storeName
          )
        : crowdPrices;

      const best = relevant.length > 0 ? relevant[0] : crowdPrices[0];

      if (best) {
        isAnchored = true;
        contextBlock += "\nCommunity price data:";
        if (args.storeName) contextBlock += `\n- Store: ${args.storeName}`;
        if (args.postcodePrefix) contextBlock += `\n- Region: ${args.postcodePrefix}`;
        if (best.averagePrice) contextBlock += `\n- Average price: \u00A3${best.averagePrice.toFixed(2)} (${best.reportCount} reports)`;
        if (best.minPrice !== undefined && best.maxPrice !== undefined)
          contextBlock += `\n- Price range: \u00A3${best.minPrice.toFixed(2)} - \u00A3${best.maxPrice.toFixed(2)}`;
      }

      if (variants.length > 0) {
        const topVariants = [...variants]
          .sort((a, b) => (b.scanCount || 0) - (a.scanCount || 0))
          .slice(0, 3);
        contextBlock += `\nCommon sizes: ${topVariants.map((v) => v.variantName).join(", ")}`;
      }
    } catch {
      // Ignore -- context is optional
    }

    const size = sizeLabel(args.size, args.unit);
    const sizeBlock = size
      ? `\nThe price must be for exactly this size: ${size}. Also return "defaultSize" and "defaultUnit" for the size you priced.`
      : "";

    const prompt = `Provide current UK supermarket price, category, and variants for "${args.itemName}".${
      contextBlock
        ? `\n${contextBlock}\nUse the community data to anchor your estimate. Stay within the reported range unless you have strong reason to disagree.\n`
        : ""
    }${sizeBlock}
Return ONLY valid JSON: {"name": "...", "normalizedName": "...", "category": "...", "estimatedPrice": 1.15, "hasVariants": true, "variants": [...]}`;

    try {
      const { result: response, metrics: aiMetrics } = await smartGenerateInstrumented(prompt, "estimateItemPrice", { temperature: 0.3, json: true });

      // Track AI usage
      await ctx.runMutation(api.aiUsage.trackAICall, {
        feature: "price_estimate",
        provider: aiMetrics.provider,
        inputTokens: aiMetrics.inputTokens,
        outputTokens: aiMetrics.outputTokens,
        estimatedCostUsd: aiMetrics.estimatedCostUsd,
        isVision: false,
        isFallback: aiMetrics.isFallback,
      });

      const result = JSON.parse(stripCodeBlocks(response));

      // Validate AI-returned price is positive before persisting
      const aiPrice = typeof result.estimatedPrice === "number" && result.estimatedPrice > 0
        ? result.estimatedPrice
        : null;

      if (aiPrice !== null) {
        await ctx.runMutation(internal.currentPrices.upsertAIEstimate, {
          normalizedName: normalizedName,
          itemName: toGroceryTitleCase(result.name || args.itemName),
          unitPrice: aiPrice,
          userId: user._id,
          size: result.defaultSize || args.size,
          unit: result.defaultUnit || args.unit,
          confidence: isAnchored ? 0.3 : undefined,
        });
      }

      if (result.hasVariants && result.variants?.length > 0) {
        await ctx.runMutation(internal.itemVariants.bulkUpsertSeeded, {
          variants: result.variants.map((variant: ParsedVariant) => ({
            baseItem: result.normalizedName || normalizedName,
            variantName: variant.variantName,
            size: variant.size,
            unit: variant.unit,
            category: normalizeCategory(result.category),
            source: "ai_seeded",
            estimatedPrice: variant.estimatedPrice,
          })),
        });
      }

      return {
        estimatedPrice: aiPrice ?? result.estimatedPrice,
        category: normalizeCategory(result.category),
        hasVariants: result.hasVariants,
        defaultSize: result.defaultSize,
        defaultUnit: result.defaultUnit,
      };
    } catch (error) {
      console.error("estimateItemPrice failed:", error);
      try { await ctx.runMutation(api.aiUsage.trackAICallError, { feature: "price_estimate" }); } catch {}
      return null;
    }
  },
});

/**
 * Replace a rough keyword estimate on a list item with an AI estimate. Call after
 * adding; rate limits and quotas are enforced by estimateItemPrice. A recent AI
 * estimate for the same item and size is reused without another AI call.
 */
export const refineListItemPrice = action({
  args: { itemId: v.id("listItems") },
  handler: async (ctx, args): Promise<{ updated: boolean; price?: number }> => {
    const item: {
      name: string; storeName?: string; size?: string; unit?: string; cachedPrice?: number;
    } | null = await ctx.runQuery(internal.listItems.getForRefine, { itemId: args.itemId });
    if (!item) return { updated: false };

    let price = item.cachedPrice;
    if (price === undefined) {
      const estimate: { estimatedPrice?: number; defaultSize?: string; defaultUnit?: string } | null =
        await ctx.runAction(api.ai.estimateItemPrice, {
          itemName: item.name,
          storeName: item.storeName,
          size: item.size,
          unit: item.unit,
        });
      const wanted = sizeLabel(item.size, item.unit);
      const priced = sizeLabel(estimate?.defaultSize, estimate?.defaultUnit);
      if (wanted && priced && !isSameSize(wanted, priced)) return { updated: false };
      price = estimate?.estimatedPrice;
    }
    if (typeof price !== "number" || !(price > 0)) return { updated: false };

    const updated: boolean = await ctx.runMutation(internal.listItems.applyRefinedPrice, {
      itemId: args.itemId,
      price,
      size: item.size,
    });
    return updated ? { updated, price } : { updated };
  },
});
