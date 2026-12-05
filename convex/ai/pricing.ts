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
import { pricePrompt } from "./pricePrompt";
import { Anchor, boundedGuess, isFirm } from "../lib/priceAnchors";
import { priceEvidence, Priced } from "../priceEvidence";
import { toGroceryTitleCase } from "../lib/titleCase";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { normalizeCategory } from "../lib/categoryNormalizer";
import { chunk, parseJsonArray, runJsonBatches, trackBatchUsage } from "./batches";
import { isSameSize, sizeLabel } from "../lib/sameSize";

const VARIANT_BATCH_SIZE = 10;

type PaidSource = "personal" | "crowdsourced";

/** A price taken straight from evidence is a paid one, but only on the pack it was paid for. */
const paidSource = (anchor: Anchor, size?: string): PaidSource | undefined =>
  size ? (anchor.source === "own" ? "personal" : "crowdsourced") : undefined;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);

/** A size and unit fit to save, or neither: the AI's JSON may hold null or junk. */
function pack(name: string, size: unknown, unit: unknown) {
  const cleaned = cleanItemForStorage(name, text(size), text(unit));
  return { defaultSize: cleaned.size, defaultUnit: cleaned.unit };
}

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

    const size = sizeLabel(args.size, args.unit);
    // Real prices first; a failed lookup must not stop the estimate
    const known: Priced = await priceEvidence(ctx, { name: args.itemName, size, storeName: args.storeName }).catch(() => ({ lines: [] }));
    const { anchor } = known;
    // What is still answered when the AI cannot be asked
    const ownPack = pack(args.itemName, size ?? anchor?.size, size ? args.unit : undefined);
    const fromEvidence = anchor && isFirm(anchor)
      ? {
          estimatedPrice: anchor.price,
          priceSource: paidSource(anchor, ownPack.defaultSize),
          category: normalizeCategory("Other"),
          hasVariants: false,
          ...ownPack,
        }
      : null;

    const rateLimit = await ctx.runMutation(api.aiUsage.checkRateLimit, { feature: "ai_estimation" });
    if (!rateLimit.allowed) return fromEvidence;

    // Check per-user monthly cap
    const usageCheck = await ctx.runQuery(api.aiUsage.canUseFeature, { feature: "price_estimate" });
    if (!usageCheck.allowed) return fromEvidence;

    // Enforce Gemini free tier RPD quota
    try {
      await enforceGeminiQuota(ctx);
    } catch (e) {
      if (e instanceof GeminiQuotaExhaustedError) return fromEvidence;
      throw e;
    }

    const normalizedName = args.itemName.toLowerCase().trim();

    const prompt = pricePrompt({
      itemName: args.itemName,
      size,
      store: args.storeName ?? known.storeId,
      region: known.region ?? args.postcodePrefix,
      evidence: known.lines,
    });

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

      const price = boundedGuess(result.estimatedPrice, anchor) ?? null;

      // A price taken from the evidence is for that pack, whatever size the AI answered
      const priced = isFirm(anchor) || price === anchor?.price ? (size ?? anchor?.size) : undefined;
      const pricedUnit = priced ? (size ? args.unit : undefined) : undefined;

      // Only the AI's own answers are cached as AI estimates; receipt prices already have a home
      if (price !== null && !isFirm(anchor)) {
        await ctx.runMutation(internal.currentPrices.upsertAIEstimate, {
          normalizedName: normalizedName,
          itemName: toGroceryTitleCase(result.name || args.itemName),
          unitPrice: price,
          userId: user._id,
          size: priced ?? text(result.defaultSize) ?? args.size,
          unit: priced ? pricedUnit : (text(result.defaultUnit) ?? args.unit),
          storeId: known.storeId,
          confidence: anchor ? anchor.confidence : undefined,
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
            estimatedPrice: boundedGuess(variant.estimatedPrice),
          })),
        });
      }

      const answered = pack(args.itemName, priced ?? result.defaultSize, priced ? pricedUnit : result.defaultUnit);

      return {
        estimatedPrice: price ?? undefined,
        // Unset means the AI's own figure
        priceSource: anchor && isFirm(anchor) ? paidSource(anchor, priced && answered.defaultSize) : undefined,
        category: normalizeCategory(result.category),
        hasVariants: result.hasVariants,
        ...answered,
      };
    } catch (error) {
      console.error("estimateItemPrice failed:", error);
      try { await ctx.runMutation(api.aiUsage.trackAICallError, { feature: "price_estimate" }); } catch {}
      return fromEvidence;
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
    let priceSource: PaidSource | undefined;
    if (price === undefined) {
      const estimate: { estimatedPrice?: number; priceSource?: PaidSource; defaultSize?: string; defaultUnit?: string } | null =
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
      priceSource = estimate?.priceSource;
    }
    if (typeof price !== "number" || !(price > 0)) return { updated: false };

    const updated: boolean = await ctx.runMutation(internal.listItems.applyRefinedPrice, {
      itemId: args.itemId,
      price,
      priceSource,
      size: item.size,
    });
    return updated ? { updated, price } : { updated };
  },
});
