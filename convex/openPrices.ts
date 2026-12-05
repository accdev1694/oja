/**
 * UK prices from Open Prices (Open Food Facts), used under the Open Database
 * License: https://prices.openfoodfacts.org. Kept in its own table so it stays
 * separate from our receipt data and can be credited, exported or dropped.
 */

import { v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { productWords } from "./lib/productWords";
import { normalizeStoreName } from "./lib/storeNormalizer";
import { sendAlert } from "./lib/alerts";

const SOURCE = "https://prices.openfoodfacts.org/api/v1/prices";
const PAGE = 100;
const MAX_PAGES = 100;
const MAX_AGE = 365 * 86_400_000;
const MAX_PRICE = 200;
const PRUNE_BATCH = 500;
const QUIET_DAYS = 5;
const ALERT = "price_import";

const openRow = {
  sourceId: v.number(),
  itemName: v.string(),
  nameKey: v.string(),
  brandKey: v.string(),
  brand: v.optional(v.string()),
  size: v.optional(v.string()),
  price: v.number(),
  date: v.number(),
  storeId: v.optional(v.string()),
  storeName: v.optional(v.string()),
  postcode: v.optional(v.string()),
};

const text = (value: unknown, max = 120) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);
const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

/** One Open Prices record as a row, or undefined when it cannot be used as a shelf price. */
export function toOpenRow(raw: unknown, now = Date.now()) {
  const item = record(raw);
  const product = record(item.product);
  const location = record(item.location);
  const itemName = text(product.product_name);
  const price = Number(item.price);
  const date = Date.parse(String(item.date));
  if (item.type !== "PRODUCT" || item.currency !== "GBP" || item.price_is_discounted === true || item.duplicate_of) return undefined;
  if (location.osm_address_country_code !== "GB" || typeof item.id !== "number") return undefined;
  if (!itemName || !(price > 0 && price <= MAX_PRICE) || !(date <= now && now - date <= MAX_AGE)) return undefined;

  const brand = text(String(product.brands ?? "").split(",")[0], 60);
  const quantity = Number(product.product_quantity);
  const unit = text(product.product_quantity_unit, 10) ?? "g";
  const storeName = text(location.osm_brand) ?? text(location.osm_name);
  return {
    sourceId: item.id,
    itemName,
    nameKey: productWords(itemName),
    brandKey: productWords(`${itemName} ${brand ?? ""}`),
    brand,
    size: quantity > 0 ? `${quantity}${unit}` : undefined,
    price,
    date,
    storeName,
    storeId: storeName ? (normalizeStoreName(storeName) ?? undefined) : undefined,
    postcode: text(location.osm_address_postcode, 12),
  };
}

export const saveBatch = internalMutation({
  args: { rows: v.array(v.object(openRow)) },
  handler: async (ctx, { rows }) => {
    let added = 0;
    for (const row of rows) {
      const known = await ctx.db.query("openPrices").withIndex("by_source", (q) => q.eq("sourceId", row.sourceId)).first();
      if (known) await ctx.db.patch(known._id, row);
      else {
        await ctx.db.insert("openPrices", row);
        added++;
      }
    }
    return added;
  },
});

export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query("openPrices").withIndex("by_date", (q) => q.lt("date", Date.now() - MAX_AGE)).take(PRUNE_BATCH);
    for (const row of old) await ctx.db.delete(row._id);
    // More waiting: carry on in a fresh transaction
    if (old.length === PRUNE_BATCH) await ctx.scheduler.runAfter(0, internal.openPrices.prune, {});
    return old.length;
  },
});

/** Raises an admin alert when the import fails, returns nothing or stops finding new prices. */
export const checkImport = internalMutation({
  args: { error: v.optional(v.string()), read: v.optional(v.number()), usable: v.optional(v.number()) },
  handler: async (ctx, args) => {
    let message: string | undefined;
    if (args.error) message = `Open Prices import failed: ${args.error}`;
    else if (args.read === 0) message = "Open Prices returned no prices";
    else if (args.read && args.usable === 0) message = `None of ${args.read} Open Prices records could be used`;
    else {
      const newest = await ctx.db.query("openPrices").order("desc").first();
      if (!newest || Date.now() - newest._creationTime > QUIET_DAYS * 86_400_000) message = `Open Prices has brought nothing new for ${QUIET_DAYS} days`;
    }
    if (!message) return false;
    // One open alert is enough: it stays until someone resolves it
    const open = await ctx.db.query("adminAlerts").withIndex("by_resolved", (q) => q.eq("isResolved", false)).order("desc").take(200);
    if (open.some((alert) => alert.alertType === ALERT)) return false;
    await sendAlert(ctx, { type: ALERT, message, severity: "warning" });
    return true;
  },
});

/** Reads the most recently uploaded UK prices. Safe to run again: records are matched by their id. */
export const importUk = internalAction({
  args: { maxPages: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ read: number; usable: number; added: number }> => {
    const pages = Math.min(args.maxPages ?? MAX_PAGES, MAX_PAGES);
    let read = 0;
    let usable = 0;
    let added = 0;
    try {
      // First, so a failing import cannot leave the table growing
      await ctx.runMutation(internal.openPrices.prune, {});
      for (let page = 1; page <= pages; page++) {
        const response = await fetch(`${SOURCE}?currency=GBP&order_by=-created&size=${PAGE}&page=${page}`, { headers: { "User-Agent": "grocery-price-import" } });
        if (!response.ok) throw new Error(`Open Prices answered ${response.status} on page ${page}`);
        const body = record(await response.json());
        const items = Array.isArray(body.items) ? body.items : [];
        read += items.length;
        const rows = items.flatMap((item) => toOpenRow(item) ?? []);
        usable += rows.length;
        if (rows.length > 0) added += await ctx.runMutation(internal.openPrices.saveBatch, { rows });
        if (items.length === 0 || page >= Number(body.pages ?? 0)) break;
      }
    } catch (error) {
      await ctx.runMutation(internal.openPrices.checkImport, { error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
    await ctx.runMutation(internal.openPrices.checkImport, { read, usable });
    return { read, usable, added };
  },
});
