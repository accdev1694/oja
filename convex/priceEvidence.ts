/** Gathers the real prices known for a product. */

import { v } from "convex/values";
import { ActionCtx, internalQuery, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { anchorPrice, Anchor, Evidence, evidenceLines, isEvidenceFor, Target } from "./lib/priceAnchors";
import { productWords } from "./lib/productWords";
import { receiptPrice, ReceiptPrice } from "./lib/receiptPrice";
import { normalizeStoreName } from "./lib/storeNormalizer";

const RECENT = 300;

/** Shared rows are keyed on the printed name, which may lead with the brand or size. */
export function nameKeys(name: string, brand?: string, size?: string): string[] {
  const scanned = name.toLowerCase().trim();
  const maker = brand?.toLowerCase().trim();
  const rest = maker ? scanned.replace(maker, " ").replace(/\s+/g, " ").trim() : "";
  const names = [...new Set([scanned, ...(maker ? [`${maker} ${rest}`.trim()] : [])])];
  const printed = size?.toLowerCase().replace(/\s+/g, "");
  return printed ? names.flatMap((key) => [key, `${printed} ${key}`, `${key} ${printed}`]) : names;
}

export interface Product {
  name: string;
  brand?: string;
  size?: string;
}

export async function gatherEvidence(ctx: QueryCtx, user: Doc<"users"> | null, product: Product): Promise<Evidence[]> {
  const wanted = `${product.name} ${product.brand ?? ""}`.trim();
  const matches = (row: { itemName: string; brand?: string }) => isEvidenceFor(wanted, row) || isEvidenceFor(product.name, row);
  const rows: Evidence[] = [];

  if (user) {
    const own = await ctx.db.query("priceHistory").withIndex("by_user", (q) => q.eq("userId", user._id)).order("desc").take(RECENT);
    for (const row of own.filter(matches)) {
      rows.push({ price: row.unitPrice, itemName: row.itemName, size: row.size, unit: row.unit, storeId: row.normalizedStoreId, region: row.region, date: row.purchaseDate, source: "own" });
    }
  }

  for (const key of nameKeys(product.name, product.brand, product.size)) {
    const shared = await ctx.db.query("currentPrices").withIndex("by_item", (q) => q.eq("normalizedName", key)).take(RECENT);
    // Rows with no reports are earlier AI guesses: never evidence
    const mine = (r: Doc<"currentPrices">) => rows.some((o) => o.source === "own" && o.price === r.unitPrice && o.date === r.lastSeenDate && o.storeId === r.normalizedStoreId);
    for (const row of shared.filter((r) => r.reportCount > 0 && matches(r) && !mine(r))) {
      rows.push({ price: row.unitPrice, itemName: row.itemName, size: row.size, unit: row.unit, storeId: row.normalizedStoreId, region: row.region, date: row.lastSeenDate, source: "shared", reports: row.reportCount });
    }
  }

  const keys = [...new Set([productWords(wanted), productWords(product.name)])].filter(Boolean);
  const seen = new Set<string>();
  for (const key of keys) {
    for (const index of ["by_name_key", "by_brand_key"] as const) {
      const field = index === "by_name_key" ? "nameKey" : "brandKey";
      const open = await ctx.db.query("openPrices").withIndex(index, (q) => q.eq(field as "nameKey", key)).take(RECENT);
      for (const row of open) {
        if (seen.has(row._id)) continue;
        seen.add(row._id);
        rows.push({ price: row.price, itemName: row.itemName, size: row.size, storeId: row.storeId, region: row.postcode, date: row.date, source: "open" });
      }
    }
  }
  return rows;
}

export interface Priced {
  anchor?: Anchor;
  lines: string[];
  storeId?: string;
  region?: string;
}

const asAnchor = (paid: ReceiptPrice): Anchor => ({
  price: paid.price,
  basis: paid.atShop ? "same_shop" : "same_size",
  source: paid.source === "personal" ? "own" : "shared",
  confidence: paid.confidence,
  count: 1,
  firm: true,
  low: paid.price,
  high: paid.price,
});

export const forProduct = internalQuery({
  args: { clerkId: v.string(), name: v.string(), brand: v.optional(v.string()), size: v.optional(v.string()), storeName: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Priced> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId)).unique();
    // Older app builds name no shop, so the user's usual one stands in
    const store = args.storeName || user?.storePreferences?.defaultStore;
    const target: Target = {
      name: args.name,
      size: args.size,
      storeId: store ? (normalizeStoreName(store) ?? undefined) : undefined,
      region: user?.postcodePrefix,
    };
    const rows = await gatherEvidence(ctx, user, args);
    const anchor = anchorPrice(target, rows);
    // Any receipt for the item comes before an estimate, from whatever shop
    const paid = anchor?.firm
      ? null
      : await receiptPrice(ctx, { name: args.name, size: args.size, store: target.storeId, userId: user?._id });
    return { anchor: paid ? asAnchor(paid) : anchor, lines: evidenceLines(rows), storeId: target.storeId, region: target.region };
  },
});

/** For actions: what is really known about this product for the signed-in user. */
export async function priceEvidence(ctx: ActionCtx, product: Product & { storeName?: string }): Promise<Priced> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return { lines: [] };
  const priced: Priced = await ctx.runQuery(internal.priceEvidence.forProduct, { clerkId: identity.subject, ...product });
  return priced;
}
