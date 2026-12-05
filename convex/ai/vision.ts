import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import { v } from "convex/values";
import {
  withAIFallbackInstrumented,
  genAI,
  openaiVisionGenerateInstrumented,
  stripCodeBlocks,
  enforceGeminiQuota,
  GeminiQuotaExhaustedError,
} from "./shared";
import { metricsFromGemini } from "../lib/aiTracking";
import type { AICallMetrics } from "../lib/aiTracking";
import { toGroceryTitleCase } from "../lib/titleCase";
import { sanitizeReceiptHeader, sanitizeReceiptItems } from "../lib/receiptItems";
import { sanitizeReceiptDetails } from "../lib/receiptDetails";
import { receiptPrompt } from "./receiptPrompt";
import { duplicateRejection } from "../receipts/duplicates";
import { retakeRejection } from "../receipts/retakes";
import { toReadLines } from "../receipts/readLines";
import { storedImageBase64 } from "./imageData";
import { knownPrice } from "../lib/knownPrice";
import { boundedGuess } from "../lib/priceAnchors";
import { priceEvidence } from "../priceEvidence";
import { AI_CATEGORY_PROMPT, normalizeCategory } from "../lib/categoryNormalizer";

/**
 * Parse receipt using Gemini Vision API
 * Extracts store name, date, items, prices, totals
 */
export const parseReceipt = action({
  args: {
    storageId: v.string(), // Convex file storage ID
  },
  handler: async (ctx, args) => {
    // 1. Rate Limit (Phase 2.1)
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    
    const rateLimit = await ctx.runMutation(api.aiUsage.checkRateLimit, { feature: "receipt_scan" });
    if (!rateLimit.allowed) {
      throw new Error("Scan rate limit reached. Please wait a minute before scanning again.");
    }

    // Enforce Gemini free tier RPD quota
    await enforceGeminiQuota(ctx);

    try {
      // Get the image URL from Convex storage
      const imageUrl = await ctx.storage.getUrl(args.storageId);

      if (!imageUrl) {
        throw new Error("Failed to get image URL");
      }

      // Fetch the image as base64 (chunked to avoid OOM on large images)
      const response = await fetch(imageUrl);
      const arrayBuffer = await response.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const CHUNK = 8192;
      const chunks: string[] = [];
      for (let i = 0; i < bytes.byteLength; i += CHUNK) {
        const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.byteLength));
        chunks.push(String.fromCharCode(...slice));
      }
      const base64Image = btoa(chunks.join(""));

      // Generate SHA-256 hash for fraud prevention
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const imageHash = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');


      const { result: parsed, metrics: aiMetrics } = await withAIFallbackInstrumented(
        "parseReceipt",
        async () => {
          const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
          const result = await model.generateContent([
            { text: receiptPrompt },
            { inlineData: { mimeType: "image/jpeg", data: base64Image } },
          ]);
          const metrics = metricsFromGemini(result.response.usageMetadata, true);
          return { result: JSON.parse(stripCodeBlocks(result.response.text().trim())), metrics };
        },
        async () => {
          const { result: text, metrics } = await openaiVisionGenerateInstrumented(receiptPrompt, base64Image);
          return { result: JSON.parse(stripCodeBlocks(text)), metrics };
        }
      );

      // Track AI usage with actual metrics
      await ctx.runMutation(api.aiUsage.trackAICall, {
        feature: "receipt_scan",
        provider: aiMetrics.provider,
        inputTokens: aiMetrics.inputTokens,
        outputTokens: aiMetrics.outputTokens,
        estimatedCostUsd: aiMetrics.estimatedCostUsd,
        isVision: true,
        isFallback: aiMetrics.isFallback,
      });

      const imageQuality = typeof parsed.imageQuality === "number" ? parsed.imageQuality : 50;

      if (parsed.rejection || imageQuality < 50) {
        return {
          storeName: parsed.storeName || "Unknown Store",
          storeAddress: "",
          purchaseDate: new Date().toISOString().split("T")[0],
          items: [],
          subtotal: 0,
          tax: 0,
          total: typeof parsed.total === "number" ? parsed.total : 0,
          imageQuality,
          rejection: parsed.rejection || "Image too blurry or unclear to read reliably",
          imageHash,
        };
      }

      const header = sanitizeReceiptHeader(parsed);
      const { storeName, total } = header;
      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

      const NON_PRODUCT_PATTERNS = /^(balance due|amount tendered|change|cash|card payment|subtotal|total|charity donation|carrier bag|price cut|savings|clubcard|nectar|meal deal saving|price crunch|bag charge|vat|receipt|thank you|points)/i;
      const items = sanitizeReceiptItems(rawItems.slice(0, 500)).filter((item) => {
        if (NON_PRODUCT_PATTERNS.test(item.name)) return false;
        return item.totalPrice >= 0 && item.unitPrice >= 0 && item.quantity >= 0;
      });

      for (const item of items) {
        item.confidence ??= imageQuality >= 70 ? 75 : 40;
        item.name = toGroceryTitleCase(item.name);
      }

      if (items.length > 0) {
        const avgItemConfidence =
          items.reduce((sum, item) => sum + (item.confidence ?? 50), 0) / items.length;
        if (avgItemConfidence < 45) {
          return {
            storeName,
            storeAddress: "",
            purchaseDate: new Date().toISOString().split("T")[0],
            items: [],
            subtotal: 0,
            tax: 0,
            total,
            imageQuality: Math.min(imageQuality, 40),
            rejection: "Most items could not be read confidently. Please retake with a clearer image.",
            imageHash,
          };
        }
      }

      if (items.length === 0 && total > 0) {
        return {
          storeName,
          storeAddress: "",
          purchaseDate: header.purchaseDate,
          items: [],
          subtotal: 0,
          tax: 0,
          total,
          imageQuality: Math.min(imageQuality, 40),
          rejection: "Could not identify any items. Please retake with a clearer image.",
          imageHash,
        };
      }

      // Kept server-side: older app builds only pass the basic fields on to the save
      const details = sanitizeReceiptDetails(parsed);
      const duplicate = await duplicateRejection(ctx, {
        clerkId: identity.subject,
        imageHash,
        storeName: header.storeName,
        total: header.total,
        purchaseDate: header.purchaseDate,
        receiptNumber: details.receiptNumber,
        purchaseTime: details.purchaseTime,
      });
      // The installed app shows a rejection as its message and saves nothing
      const refusal =
        duplicate ??
        (await retakeRejection(ctx, {
          clerkId: identity.subject,
          total: header.total,
          receiptNumber: details.receiptNumber,
          purchaseDate: header.purchaseDate,
        }));
      if (refusal) {
        return { ...header, items: [], imageQuality, imageHash, rejection: refusal };
      }
      await ctx.runMutation(internal.receipts.readings.save, {
        clerkId: identity.subject,
        imageStorageId: args.storageId,
        imageHash,
        imageQuality,
        storeName: header.storeName,
        total: header.total,
        purchaseDate: header.purchaseDate,
        details,
        readLines: toReadLines(items),
      });

      return {
        ...header,
        details,
        items,
        imageQuality,
        imageHash,
      };
    } catch (error) {
      console.error("Receipt parsing failed:", error);
      try { await ctx.runMutation(api.aiUsage.trackAICallError, { feature: "receipt_scan" }); } catch {}
      if (error instanceof SyntaxError) {
        throw new Error("Failed to read receipt format. Please try again with a clearer image.");
      }
      throw new Error(
        error instanceof Error
          ? error.message
          : "Failed to parse receipt. Please try taking the photo again."
      );
    }
  },
});

/**
 * Scan a physical product photo and extract product details using AI vision.
 */
export const scanProduct = action({
  args: {
    storageId: v.string(),
    // A second photo of the same product, such as the side that shows the size
    otherSideStorageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Check per-user monthly cap
    const usageCheck = await ctx.runQuery(api.aiUsage.canUseFeature, { feature: "product_scan" });
    if (!usageCheck.allowed) {
      return { success: false, rejection: "You've reached your monthly product scan limit. Upgrade for more.", confidence: 0 };
    }

    // Enforce Gemini free tier RPD quota
    try {
      await enforceGeminiQuota(ctx);
    } catch (e) {
      if (e instanceof GeminiQuotaExhaustedError) {
        return { success: false, rejection: "AI capacity reached for today. Please try again tomorrow.", confidence: 0 };
      }
      throw e;
    }

    try {
      const sides = [args.storageId, ...(args.otherSideStorageId ? [args.otherSideStorageId] : [])];
      const images = await Promise.all(sides.map((id) => storedImageBase64(ctx, id)));

      const productPrompt = `You are a UK grocery product identifier. Analyse this photo and extract details.
The photo shows a physical product (front, back, or side) or loose items.

FIELDS:
- name: (string) Product type + brand. MAX 25 chars. No size, no weight, no marketing copy. If over 25 chars, drop the brand. e.g. "Leave-In Conditioner Cantu", "Semi-Skimmed Milk Tesco", "Crisps Walkers", "Chicken Breast".
- category: (string) One of: ${AI_CATEGORY_PROMPT}.
- quantity: (number) Usually 1. Only use > 1 if you see multiple distinct packages of the exact same product.
- size: (string or null) ONE measurement only. e.g. "500g", "2L", "4 pack", "2pt". null if not visible.
- unit: (string or null) Unit from the size. e.g. "g", "L", "pack", "pt". null if size is null.
- sizeSource: (string) One of "visible", "estimated", or "unknown".
- brand: (string or null)
- estimatedPrice: (number) Best estimate of UK retail price in GBP.
- confidence: (number 0-100)

RULES:
- "name" must be product type FIRST, then brand. Never include size, weight, or flavour descriptions. Product type must be semantically complete — e.g. "Shower Gel" not "Shower", "Washing Up Liquid" not "Washing Up", "Fabric Softener" not "Fabric". If the label only shows a partial name, infer the full product type from the product image, packaging shape, and category context.
- "size" must be ONE metric measurement. Prefer: ml, L, g, kg, pints, pack. If label shows both metric and imperial (e.g. "227g (8oz)"), use ONLY the metric value ("227g"). Never include both.
- Total display will be "{size} {name}" so keep both concise. When truncated, product type is more important than brand.

${images.length > 1 ? "\nYou are given two photos of ONE product from different sides. Combine what both show into a single answer.\n" : ""}
Return ONLY valid JSON.`;

      const { result: parsed, metrics: aiMetrics } = await withAIFallbackInstrumented(
        "scanProduct",
        async () => {
          const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
          const result = await model.generateContent([
            { text: productPrompt },
            ...images.map((data) => ({ inlineData: { mimeType: "image/jpeg", data } })),
          ]);
          const metrics = metricsFromGemini(result.response.usageMetadata, true);
          return { result: JSON.parse(stripCodeBlocks(result.response.text().trim())), metrics };
        },
        async () => {
          const { result: text, metrics } = await openaiVisionGenerateInstrumented(productPrompt, images);
          return { result: JSON.parse(stripCodeBlocks(text)), metrics };
        }
      );

      // Track AI usage with actual metrics
      await ctx.runMutation(api.aiUsage.trackAICall, {
        feature: "product_scan",
        provider: aiMetrics.provider,
        inputTokens: aiMetrics.inputTokens,
        outputTokens: aiMetrics.outputTokens,
        estimatedCostUsd: aiMetrics.estimatedCostUsd,
        isVision: true,
        isFallback: aiMetrics.isFallback,
      });

      const confidence = typeof parsed.confidence === "number" ? parsed.confidence : 0;

      if (parsed.rejection || confidence < 30) {
        return {
          success: false,
          rejection: (parsed.rejection as string) || "Product not recognised. Snap the label showing name and size.",
          confidence,
        };
      }

      const name = typeof parsed.name === "string" ? toGroceryTitleCase(parsed.name.slice(0, 30)) : "Unknown Product";
      const size = typeof parsed.size === "string" ? parsed.size : undefined;
      const guess = typeof parsed.estimatedPrice === "number" && isFinite(parsed.estimatedPrice) && parsed.estimatedPrice > 0 ? parsed.estimatedPrice : undefined;
      // A price seen on a receipt beats the AI's guess; a failed lookup must not fail the scan
      const brand = typeof parsed.brand === "string" ? parsed.brand : undefined;
      // Matched on the uncut name: a dropped last word can name a different product
      const fullName = typeof parsed.name === "string" ? parsed.name : name;
      const paid = await knownPrice(ctx, { name: fullName, brand, size }).catch(() => undefined);
      const related = paid === undefined ? (await priceEvidence(ctx, { name: fullName, brand, size }).catch(() => undefined))?.anchor : undefined;

      return {
        success: true,
        name,
        category: typeof parsed.category === "string" ? normalizeCategory(parsed.category) : "Other",
        quantity: typeof parsed.quantity === "number" ? parsed.quantity : 1,
        size,
        unit: typeof parsed.unit === "string" ? parsed.unit : undefined,
        brand,
        estimatedPrice: paid ?? boundedGuess(guess, related),
        priceFromReceipt: paid !== undefined,
        confidence,
        sizeSource: typeof parsed.sizeSource === "string" ? parsed.sizeSource : "unknown",
      };
    } catch (error) {
      console.error("Product scanning failed:", error);
      try { await ctx.runMutation(api.aiUsage.trackAICallError, { feature: "product_scan" }); } catch {}
      return {
        success: false,
        rejection: "Failed to identify product. Please try again.",
        confidence: 0,
      };
    }
  },
});
