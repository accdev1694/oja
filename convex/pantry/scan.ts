import { v } from "convex/values";
import { mutation } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import {
  ACTIVE_PANTRY_CAP,
  requireUser,
  enforceActiveCap,
  updateAddItemsChallenge,
} from "./helpers";
import { getIconForItem } from "../iconMapping";
import { checkFeatureAccess } from "../lib/featureGating";
import { isDuplicateItem } from "../lib/fuzzyMatch";
import { listSourceFromPantry, pantrySourceFromListItem } from "../lib/priceSource";
import { toGroceryTitleCase } from "../lib/titleCase";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { normalizeCategory } from "../lib/categoryNormalizer";
import { enrichGlobalFromProductScan } from "../lib/globalEnrichment";

export const addBatchFromScan = mutation({
  args: {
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
    const now = Date.now();

    const existing = await ctx.db
      .query("pantryItems")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();

    // Compute cap upfront once to avoid N+1 `canAddPantryItem` calls inside
    // the loop. Track `activeCount` in-memory so per-item decisions are cheap
    // and archived→active reactivations also respect the free-tier cap.
    const { isPremium, features } = await checkFeatureAccess(ctx, user._id);
    const freeCap = features.maxPantryItems;
    const hasLimit = !isPremium && freeCap !== -1;
    let activeCount = existing.filter((p) => p.status === "active").length;
    const capMax = hasLimit ? freeCap : undefined;

    let added = 0;
    let restocked = 0;
    let skippedCap = 0;
    const skippedIndexes: number[] = [];
    // The pantry row each scanned item landed on, so the app can open one to edit
    const itemIds: Id<"pantryItems">[] = [];

    for (let i = 0; i < args.items.length; i++) {
      const item = args.items[i];
      // Don't reactivate downgrade-pruned items via scanning — they should
      // only come back through `restoreDowngradePrunedItems` on resubscribe.
      // If the user is on free tier and scans a pruned item, we'll create a
      // fresh active copy (subject to the cap); on resub the restore flow
      // will dedup-merge the stale archived copy into the active one.
      const existingItem = existing.find((p) =>
        p.archiveReason !== "downgrade_prune" &&
        isDuplicateItem(item.name, item.size, p.name, p.defaultSize)
      );

      // Both new inserts and archived→active reactivations grow activeCount,
      // so both must be gated against the free-tier cap.
      const willIncreaseActive = !existingItem || existingItem.status === "archived";
      if (willIncreaseActive && hasLimit && activeCount >= freeCap) {
        skippedCap++;
        skippedIndexes.push(i);
        continue;
      }

      const scanSource = pantrySourceFromListItem({ priceSource: item.priceSource });

      if (existingItem) {
        const cleaned = cleanItemForStorage(existingItem.name, item.size ?? existingItem.defaultSize, item.unit ?? existingItem.defaultUnit);
        const wasArchived = existingItem.status === "archived";
        await ctx.db.patch(existingItem._id, {
          stockLevel: "stocked",
          // Only a price the user typed replaces a real one; others replace estimates
          ...(item.estimatedPrice != null && (item.priceSource === "manual" || existingItem.lastPrice == null || listSourceFromPantry(existingItem.priceSource) === "ai")
            ? { lastPrice: item.estimatedPrice, priceSource: scanSource }
            : {}),
          ...(cleaned.size ? { defaultSize: cleaned.size, defaultUnit: cleaned.unit } : {}),
          ...(item.quantity ? { quantity: (existingItem.quantity ?? 0) + item.quantity } : {}),
          purchaseCount: (existingItem.purchaseCount ?? 0) + 1,
          lastPurchasedAt: now,
          ...(wasArchived ? { status: "active", archivedAt: undefined, archiveReason: undefined } : {}),
          updatedAt: now,
        });
        restocked++;
        itemIds.push(existingItem._id);
        if (wasArchived) activeCount++;
      } else {
        // 150-item hard ceiling is orthogonal to free-tier cap — only call
        // `enforceActiveCap` when we're actually near it, not per-item.
        if (activeCount >= ACTIVE_PANTRY_CAP) {
          await enforceActiveCap(ctx, user._id);
        }

        const cleaned = cleanItemForStorage(toGroceryTitleCase(item.name), item.size, item.unit);
        const normCat = normalizeCategory(item.category);
        const newId = await ctx.db.insert("pantryItems", {
          userId: user._id,
          name: cleaned.name,
          category: normCat,
          icon: getIconForItem(cleaned.name, normCat),
          stockLevel: "stocked",
          status: "active",
          nameSource: "system",
          autoAddToList: false,
          purchaseCount: 1,
          lastPurchasedAt: now,
          ...(cleaned.size ? { defaultSize: cleaned.size } : {}),
          ...(cleaned.unit ? { defaultUnit: cleaned.unit } : {}),
          ...(item.quantity ? { quantity: item.quantity } : {}),
          ...(item.estimatedPrice != null ? { lastPrice: item.estimatedPrice, priceSource: scanSource } : {}),
          createdAt: now,
          updatedAt: now,
        });
        added++;
        itemIds.push(newId);
        activeCount++;
      }

      // Global enrichment is best-effort — never fail the whole batch because
      // a single item couldn't be enriched into the global catalog.
      try {
        await enrichGlobalFromProductScan(ctx, item, user._id);
      } catch (err) {
        console.error(`[addBatchFromScan] enrichment failed for "${item.name}":`, err);
      }
    }

    if (added > 0 || restocked > 0) {
      await ctx.runMutation(internal.insights.checkPantryAchievements, { userId: user._id });
    }
    // Challenge counter only counts truly-new adds, not restocks — restocking
    // an existing item doesn't progress the "Add 10 new items" challenge.
    if (added > 0) {
      await updateAddItemsChallenge(ctx, user._id, added);
    }

    return { added, restocked, skippedCap, skippedIndexes, capMax, itemIds };
  },
});
