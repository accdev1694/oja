import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import { v } from "convex/values";
import {
  withAIFallbackInstrumented,
  geminiGenerateInstrumented,
  openaiGenerateInstrumented,
  stripCodeBlocks,
  enforceGeminiQuota,
  GeminiQuotaExhaustedError,
} from "./shared";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { parseJsonArray, runJsonBatches, trackBatchUsage } from "./batches";
import { buildSeedPrompt, planSeedBatches, SeedBatch } from "./seedPrompts";
import { getCuisineFoods } from "../lib/cuisineFoods";
import { seedItemKey } from "../lib/seedDedupe";
import { normalizeCategory } from "../lib/categoryNormalizer";

export interface SeedItem {
  name: string;
  category: string;
  stockLevel: "stocked" | "low" | "out";
  source?: "local" | "cultural";
  estimatedPrice?: number;
  priceSource?: "ai_estimate" | "crowdsourced" | "default_estimate";
  hasVariants?: boolean;
  defaultSize?: string;
  defaultUnit?: string;
}

interface PopularVariant {
  name: string;
  category: string;
  size: string;
  unit: string;
  brand?: string;
  estimatedPrice?: number;
  source: string;
  scanCount: number;
  userCount: number;
}

function deduplicateItems(items: SeedItem[]): SeedItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item.name) return false;
    const key = seedItemKey(item.name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Curated British staples that survive even a full AI generation
const MIN_CURATED_ITEMS = 50;
// Matches the onboarding cap in pantryItems.bulkCreate
const MAX_SEED_ITEMS = 250;

/**
 * Keeps every curated food for the chosen cuisines, then the curated staples,
 * then the AI items; remaining curated and popular items fill up to the target.
 */
export function mergeSeedItems(
  curated: SeedItem[],
  ai: SeedItem[],
  popular: SeedItem[],
  target: number
): SeedItem[] {
  const cultural = curated.filter((item) => item.source === "cultural");
  const staples = curated.filter((item) => item.source !== "cultural");
  const reserved = new Set([...cultural, ...staples.slice(0, MIN_CURATED_ITEMS)]);
  const all = deduplicateItems([...cultural, ...staples, ...ai, ...popular]);

  const kept = all.filter((item) => reserved.has(item));
  // If something has to give, cultural AI items outrank local ones
  const paid = new Set(ai);
  const aiKept = all
    .filter((item) => paid.has(item))
    .sort((a, b) => Number(b.source === "cultural") - Number(a.source === "cultural"));
  const chosen = new Set([...kept, ...aiKept].slice(0, MAX_SEED_ITEMS));

  let room = Math.min(MAX_SEED_ITEMS, target) - chosen.size;
  return all
    .filter((item) => chosen.has(item) || (!paid.has(item) && !reserved.has(item) && room-- > 0))
    .slice(0, MAX_SEED_ITEMS)
    .map((item) => ({ ...item, category: normalizeCategory(item.category) }));
}

export const generateHybridSeedItems = action({
  args: {
    country: v.string(),
    cuisines: v.array(v.string()),
  },
  handler: async (ctx, args): Promise<SeedItem[]> => {
    const { country, cuisines } = args;
    const totalItems = 200;

    // Cuisine fallback is computed once and reused in every code path below.
    // Reusing a single array keeps the ordering / dedup / quota math coherent
    // and avoids redundant calls to getCuisineFoods.
    const cuisineFallback = getFallbackItems(country, cuisines);

    // Reserve a cuisine quota so culturally-specific items always land in the
    // pantry. Without this, the globally-popular crowdsourced pool (dominated
    // by UK staples) would saturate the budget and squeeze cuisine content out.
    // The quota is sized to the actual cuisine fallback length (with a cap so
    // very-many-cuisine users still get enough popular variants to fill slots).
    const hasNonBritishCuisine = cuisines.some(
      (c) => c.trim().toLowerCase() !== "british"
    );
    const cuisineQuota = hasNonBritishCuisine
      ? Math.min(cuisineFallback.length, 140)
      : 0;
    const globalItemsLimit = totalItems - cuisineQuota;

    // Check per-user monthly cap — fall back to hardcoded items if exceeded
    const usageCheck = await ctx.runQuery(api.aiUsage.canUseFeature, { feature: "pantry_seed" });
    if (!usageCheck.allowed) return cuisineFallback;

    // Enforce Gemini free tier RPD quota — fall back to hardcoded items if exhausted
    try {
      await enforceGeminiQuota(ctx);
    } catch (e) {
      if (e instanceof GeminiQuotaExhaustedError) {
        return cuisineFallback;
      }
      throw e;
    }

    let globalItems: SeedItem[] = [];
    try {
      const popularVariants = await ctx.runQuery(
        internal.itemVariants.getPopularForSeeding,
        { limit: globalItemsLimit }
      );

      if (popularVariants.length > 0) {
        const variants = popularVariants as PopularVariant[];
        const normalizedNames = variants.map((variant) =>
          (variant.name ?? "").toLowerCase().trim()
        );
        const crowdPrices = await ctx.runQuery(
          internal.currentPrices.getBatchPrices,
          { normalizedNames }
        );

        globalItems = variants.map((variant) => {
          const normName = (variant.name ?? "").toLowerCase().trim();
          const crowdPrice = crowdPrices[normName];
          return {
            name: variant.name,
            category: variant.category,
            stockLevel: "stocked" as const,
            source: "local" as const,
            estimatedPrice: crowdPrice?.price ?? variant.estimatedPrice,
            priceSource: crowdPrice ? ("crowdsourced" as const) : ("ai_estimate" as const),
            hasVariants: true,
            defaultSize: variant.size,
            defaultUnit: variant.unit,
          };
        });
      }
    } catch (error) {
      console.warn("[generateHybridSeedItems] Global DB query failed:", error);
    }

    const remainingSlots = totalItems - globalItems.length;
    if (remainingSlots <= 0) {
      // Even if the crowdsourced pool filled the quota, still inject the cuisine
      // fallback FIRST so slicing preserves cultural content. Without this branch
      // cuisine-specific items would be dropped entirely on busy-catalogue days.
      return deduplicateItems([...cuisineFallback, ...globalItems]).slice(0, totalItems);
    }

    // H1 fix: Sanitize user inputs before injecting into AI prompt
    const sanitize = (s: string) => s.replace(/[^\w\s,'-]/g, "").slice(0, 50);
    const safeCountry = sanitize(country);
    const safeCuisines = cuisines.map(sanitize).filter(Boolean);
    if (safeCuisines.length === 0) {
      return deduplicateItems([...globalItems, ...cuisineFallback]).slice(0, totalItems);
    }
    const cuisineList = safeCuisines.join(", ");
    // existingNames must include BOTH globalItems and cuisineFallback names —
    // otherwise the AI can return duplicates of curated cuisine items and waste
    // generation slots that would be silently deduped away downstream.
    const existingNames = new Set([
      ...globalItems.map((i) => i.name.toLowerCase().trim()),
      ...cuisineFallback.map((i) => i.name.toLowerCase().trim()),
    ]);
    const isFullGeneration = remainingSlots === totalItems;
    // Gap-path itemCount must subtract cuisineFallback.length because those
    // items will occupy the leading slots of the final dedup+slice. Without
    // this, the AI is asked for N items but only ~(N - cuisineFallback) survive.
    const effectiveAiSlots = isFullGeneration
      ? totalItems
      : Math.max(0, remainingSlots - cuisineFallback.length);
    const itemCount = effectiveAiSlots;

    // Gap path with no remaining AI slots: skip the AI call entirely and
    // return the curated fallback + popular variants directly.
    if (!isFullGeneration && effectiveAiSlots === 0) {
      return deduplicateItems([...cuisineFallback, ...globalItems]).slice(0, totalItems);
    }

    const batches = isFullGeneration
      ? planSeedBatches(totalItems, safeCuisines)
      : planSeedBatches(itemCount, safeCuisines, 0);
    const avoid = globalItems.slice(0, 50).map((i) => i.name);

    function parseSeedResponse(responseText: string, batch: SeedBatch): SeedItem[] {
      return parseJsonArray(stripCodeBlocks(responseText))
        .filter((item) => typeof item.name === "string" && item.name.length > 0 && typeof item.category === "string")
        .filter((item) => !existingNames.has(String(item.name).toLowerCase().trim()))
        .map((item) => {
          const size = typeof item.defaultSize === "string" ? item.defaultSize : undefined;
          const unit = typeof item.defaultUnit === "string" ? item.defaultUnit : undefined;
          const cleanedItem = cleanItemForStorage(String(item.name), size, unit);
          const price = typeof item.estimatedPrice === "number" && item.estimatedPrice > 0 ? item.estimatedPrice : undefined;
          return {
            name: cleanedItem.name,
            category: String(item.category),
            defaultSize: cleanedItem.size,
            defaultUnit: cleanedItem.unit,
            estimatedPrice: price,
            priceSource: price === undefined ? undefined : ("ai_estimate" as const),
            hasVariants: item.hasVariants === true,
            stockLevel: "stocked" as const,
            source: batch.source,
          };
        })
        .slice(0, batch.count);
    }

    const operation = isFullGeneration ? "generateHybridSeedItems" : "generateHybridSeedItems-gap";
    const { items: aiItems, metrics } = await runJsonBatches(
      batches,
      (batch) => {
        const prompt = buildSeedPrompt(batch, safeCountry, avoid);
        const options = { temperature: 0.8, maxTokens: 8000, json: true };
        const parse = async (generate: typeof geminiGenerateInstrumented) => {
          const { result, metrics } = await generate(prompt, options);
          return { result: parseSeedResponse(result, batch), metrics };
        };
        return withAIFallbackInstrumented(
          operation,
          () => parse(geminiGenerateInstrumented),
          () => parse(openaiGenerateInstrumented)
        );
      },
      3
    );

    try {
      if (metrics.length > 0) {
        await trackBatchUsage(ctx, "pantry_seed", metrics);
      } else {
        await ctx.runMutation(api.aiUsage.trackAICallError, { feature: "pantry_seed" });
      }
    } catch (trackErr) {
      console.error("[pantry seed] Failed to track AI usage:", trackErr);
    }

    // Order matters: cuisineFallback goes first, but never at the cost of AI items
    return mergeSeedItems(cuisineFallback, aiItems, globalItems, totalItems);
  },
});

export function getFallbackItems(_country: string, cuisines: string[]): SeedItem[] {
  const cuisineItems = getCuisineFoods(cuisines, 200);
  return cuisineItems.map((item) => ({
    name: item.name,
    category: item.category,
    stockLevel: "stocked" as const,
    source: item.source,
    estimatedPrice: item.estimatedPrice,
    priceSource: item.estimatedPrice === undefined ? undefined : ("default_estimate" as const),
    hasVariants: item.hasVariants,
    defaultSize: item.defaultSize,
    defaultUnit: item.defaultUnit,
  }));
}
