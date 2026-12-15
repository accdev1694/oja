import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { api } from "../_generated/api";
import {
  requireUser,
  recalculateListTotal,
  findDuplicateListItem,
} from "./helpers";
import { getUserListPermissions } from "../partners";
import { toGroceryTitleCase } from "../lib/titleCase";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { getEmergencyPriceEstimate } from "../lib/priceValidator";
import { resolveCategory } from "../lib/priceKeywords";
import { listSourceFromPantry } from "../lib/priceSource";
import { preferReceipt, receiptPrice, Priced } from "../lib/receiptPrice";
import { enrichGlobalFromProductScan } from "../lib/globalEnrichment";
import { Id } from "../_generated/dataModel";

export const addBatchFromScan = mutation({
  args: {
    listId: v.id("shoppingLists"),
    items: v.array(
      v.object({
        name: v.string(),
        category: v.string(),
        size: v.optional(v.string()),
        unit: v.optional(v.string()),
        quantity: v.optional(v.number()),
        estimatedPrice: v.optional(v.number()),
        priceSource: v.optional(v.union(v.literal("personal"), v.literal("crowdsourced"), v.literal("ai"), v.literal("manual"))),
        brand: v.optional(v.string()),
        confidence: v.optional(v.number()),
        imageStorageId: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const perms = await getUserListPermissions(ctx, args.listId, user._id);
    if (!perms.canEdit) throw new Error("Unauthorized");

    const now = Date.now();
    let added = 0;
    let bumped = 0;
    // The rows each scanned item landed on, in order, so the app can open one to edit
    const itemIds: Id<"listItems">[] = [];
    const list = await ctx.db.get(args.listId);
    const store = list?.normalizedStoreId ?? list?.storeName;

    for (const item of args.items) {
      const existing = await findDuplicateListItem(ctx, args.listId, item.name, item.size);
      if (existing) {
        await ctx.db.patch(existing._id, { quantity: existing.quantity + (item.quantity || 1), updatedAt: now });
        bumped++;
        itemIds.push(existing._id);
      } else {
        const cleaned = cleanItemForStorage(item.name, item.size, item.unit);
        const category = resolveCategory(cleaned.name, item.category) ?? item.category;

        // Zero-blank-price: fallback to emergency estimate when scan has no price
        let { price: finalPrice, source: priceSource = "ai", confidence: priceConfidence }: Priced = await preferReceipt(
          ctx,
          {
            price: item.estimatedPrice,
            source: item.priceSource ?? "ai",
            confidence: item.priceSource === "manual" ? 0.95 : item.priceSource && item.priceSource !== "ai" ? 0.8 : 0.5,
          },
          { ...cleaned, store, userId: user._id }
        );
        if (finalPrice === undefined) {
          const emergency = getEmergencyPriceEstimate(cleaned.name, category);
          finalPrice = emergency.price;
          priceSource = "ai";
          priceConfidence = 0.3;
        }

        const newId = await ctx.db.insert("listItems", {
          listId: args.listId,
          userId: user._id,
          name: cleaned.name,
          category,
          quantity: item.quantity || 1,
          size: cleaned.size,
          unit: cleaned.unit,
          estimatedPrice: finalPrice,
          priceSource,
          priceConfidence,
          isChecked: false,
          autoAdded: false,
          priority: "should-have",
          createdAt: now,
          updatedAt: now,
        });
        added++;
        itemIds.push(newId);
      }
      await enrichGlobalFromProductScan(ctx, item, user._id);
    }

    await recalculateListTotal(ctx, args.listId);
    return { added, bumped, itemIds };
  },
});

export const addItemMidShop = mutation({
  args: {
    listId: v.id("shoppingLists"),
    name: v.string(),
    quantity: v.number(),
    actualPrice: v.optional(v.number()),
    storeId: v.optional(v.string()),
    storeName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const perms = await getUserListPermissions(ctx, args.listId, user._id);
    if (!perms.canEdit) throw new Error("Unauthorized");

    const cleaned = cleanItemForStorage(toGroceryTitleCase(args.name), undefined, undefined);

    // Zero-blank-price: ensure price is set even if actualPrice is undefined
    let finalPrice = args.actualPrice;
    let priceSource: "personal" | "crowdsourced" | "ai" | "manual" = "manual";
    let priceConfidence = 0.95;
    if (finalPrice === undefined) {
      const found = await receiptPrice(ctx, { ...cleaned, store: args.storeId ?? args.storeName, userId: user._id });
      finalPrice = found?.price ?? getEmergencyPriceEstimate(cleaned.name, undefined).price;
      priceSource = found?.source ?? "ai";
      priceConfidence = found?.confidence ?? 0.3;
    }

    const itemId = await ctx.db.insert("listItems", {
      listId: args.listId,
      userId: user._id,
      name: cleaned.name,
      category: resolveCategory(cleaned.name),
      size: cleaned.size,
      unit: cleaned.unit,
      quantity: args.quantity,
      actualPrice: args.actualPrice,
      estimatedPrice: finalPrice,
      priceSource,
      priceConfidence,
      isChecked: true,
      checkedAt: Date.now(),
      checkedByUserId: user._id,
      addedMidShop: true,
      purchasedAtStoreId: args.storeId,
      purchasedAtStoreName: args.storeName,
      autoAdded: false,
      priority: "should-have",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    await recalculateListTotal(ctx, args.listId);
    return itemId;
  },
});

export const addFromPantryBulk = mutation({
  args: {
    listId: v.id("shoppingLists"),
    pantryItemIds: v.array(v.id("pantryItems")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const perms = await getUserListPermissions(ctx, args.listId, user._id);
    if (!perms.canEdit) throw new Error("Unauthorized");

    let added = 0;
    const now = Date.now();
    const list = await ctx.db.get(args.listId);
    const store = list?.normalizedStoreId ?? list?.storeName;

    for (const pid of args.pantryItemIds) {
      const pantryItem = await ctx.db.get(pid);
      if (!pantryItem || pantryItem.userId !== user._id) continue;

      const existing = await findDuplicateListItem(ctx, args.listId, pantryItem.name, pantryItem.defaultSize);
      if (existing) continue;

      const cleaned = cleanItemForStorage(pantryItem.name, pantryItem.defaultSize, pantryItem.defaultUnit);

      // Zero-blank-price: fallback to emergency estimate when pantry has no price
      const carried = listSourceFromPantry(pantryItem.priceSource);
      let { price: estimatedPrice, source: priceSource = carried, confidence: priceConfidence }: Priced = await preferReceipt(
        ctx,
        { price: pantryItem.lastPrice, source: carried, confidence: carried === "ai" ? 0.5 : 0.8 },
        { ...cleaned, store, userId: user._id }
      );
      if (estimatedPrice === undefined) {
        const emergency = getEmergencyPriceEstimate(cleaned.name, pantryItem.category);
        estimatedPrice = emergency.price;
        priceSource = "ai";
        priceConfidence = 0.3;
      }

      await ctx.db.insert("listItems", {
        listId: args.listId,
        userId: user._id,
        pantryItemId: pid,
        name: cleaned.name,
        category: pantryItem.category,
        quantity: 1,
        size: cleaned.size,
        unit: cleaned.unit,
        estimatedPrice,
        priceSource,
        priceConfidence,
        isChecked: false,
        autoAdded: true,
        priority: "should-have",
        createdAt: now,
        updatedAt: now,
      });
      added++;
    }

    await recalculateListTotal(ctx, args.listId);
    return { added };
  },
});

export const addAndSeedPantry = mutation({
  args: {
    listId: v.id("shoppingLists"),
    name: v.string(),
    category: v.string(),
    quantity: v.number(),
    size: v.optional(v.string()),
    unit: v.optional(v.string()),
    estimatedPrice: v.optional(v.number()),
    priceSource: v.optional(v.union(v.literal("personal"), v.literal("crowdsourced"), v.literal("ai"), v.literal("manual"))),
    force: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ status: string; itemId?: Id<"listItems">; existingItemId?: Id<"listItems">; [key: string]: unknown }> => {
    await requireUser(ctx);

    const category = resolveCategory(args.name, args.category) ?? args.category;
    const pantryId: Id<"pantryItems"> = await ctx.runMutation(api.pantryItems.create, {
      name: args.name,
      category,
      stockLevel: "out" as const,
    });

    return await ctx.runMutation(api.listItems.create, {
      listId: args.listId,
      name: args.name,
      category,
      quantity: args.quantity,
      size: args.size,
      unit: args.unit,
      estimatedPrice: args.estimatedPrice,
      priceSource: args.priceSource,
      pantryItemId: pantryId,
      force: args.force ?? false,
    });
  },
});
