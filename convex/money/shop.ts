/** Where shopping meets pockets: a shop paid without a receipt, and what open lists still need. */

import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { internalMutation, MutationCtx, query, QueryCtx } from "../_generated/server";
import { getCurrentUser } from "../lib/auth";
import { normalizeCategory } from "../lib/categoryNormalizer";
import { closeFigures, daysApart, findTwin, samePayee } from "../lib/money/ledger";
import { getStoreInfoSafe } from "../lib/storeNormalizer";
import { splitByItems } from "../lib/money/categorize";
import { MAX_PENCE, toPence } from "../lib/money/pence";
import { addDays, isDay, ukDay } from "../lib/money/period";
import { recloseDay } from "./close";
import { entriesBetween, optionalMoney, pocketsOf, profileOf, receiptSpaceOf } from "./helpers";
import { standing } from "./overview";

/** The name the bank is likely to show: the list's store, then where items were ticked off. */
function shopMerchant(list: Doc<"shoppingLists">, items: Doc<"listItems">[]): string {
  const store =
    list.storeName ??
    items.find((i) => i.isChecked && i.purchasedAtStoreName)?.purchasedAtStoreName ??
    (list.normalizedStoreId ? getStoreInfoSafe(list.normalizedStoreId)?.displayName : undefined);
  return (store ?? "Shopping").slice(0, 80);
}

/**
 * Where a shop's money would go, or null when there is nothing to add: no
 * pockets, a bad amount, or this shop is already in the ledger. Reads only.
 */
async function shopTarget(ctx: QueryCtx, userId: Id<"users">, list: Doc<"shoppingLists">, pence: number) {
  if (!Number.isInteger(pence) || pence <= 0 || pence > MAX_PENCE) return { ok: false as const, skipped: "invalid" as const };
  const space = await receiptSpaceOf(ctx, userId);
  const profile = space ? await profileOf(ctx, space._id) : null;
  if (!space || !profile) return { ok: false as const, skipped: "setup" as const };

  const day = ukDay();
  const nearby = await entriesBetween(ctx, space._id, addDays(day, -3), addDays(day, 3));
  // A receipt for this list, whatever its date, has already counted this shop
  const receipts = await ctx.db.query("receipts").withIndex("by_list", (q) => q.eq("listId", list._id)).collect();
  for (const r of receipts) {
    if (r.isHidden) continue;
    const counted = await ctx.db.query("moneyEntries").withIndex("by_receipt", (q) => q.eq("receiptId", r._id)).first();
    if (counted?.spaceId === space._id) return { ok: false as const, skipped: "duplicate" as const };
  }
  const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", list._id)).collect();
  const merchant = shopMerchant(list, items);
  for (const entry of nearby) {
    if (entry.listId === list._id) return { ok: false as const, skipped: "duplicate" as const };
    // Another shop's line, or a receipt for another list, is not this shop
    if (entry.listId) continue;
    const other = entry.receiptId ? await ctx.db.get(entry.receiptId) : null;
    if (other?.listId && other.listId !== list._id) continue;
    // A receipt scanned on its own before the shop was finished, for about the same money here
    if (entry.receiptId && entry.addedBy === userId && closeFigures(entry.pence, pence) && daysApart(entry.day, day) <= 1 && samePayee(entry.merchant, merchant)) {
      return { ok: false as const, skipped: "duplicate" as const };
    }
    if (!entry.receiptId) continue;
    // A receipt for this list, or one for the same money today, is this shop
    if (entry.pence === pence && entry.day === day && (!entry.addedBy || entry.addedBy === userId)) return { ok: false as const, skipped: "duplicate" as const };
    if (other?.listId === list._id) return { ok: false as const, skipped: "duplicate" as const };
  }
  return { ok: true as const, space, day, nearby };
}

/**
 * Records what a finished list cost when no receipt was scanned. Does nothing
 * without pockets, or when this shop is already in the ledger. When the bank
 * already shows the payment, that line is the shop and is not added to.
 */
export async function recordShopSpend(
  ctx: MutationCtx,
  userId: Id<"users">,
  list: Doc<"shoppingLists">,
  items: Doc<"listItems">[],
  pence: number
): Promise<boolean> {
  const target = await shopTarget(ctx, userId, list, pence);
  if (!target.ok) return false;
  const { space, day, nearby } = target;

  const pockets = (await pocketsOf(ctx, space._id)).filter((p) => !p.archivedDay);
  const groceries = pockets.find((p) => p.templateKey === "groceries") ?? pockets.find((p) => p.templateKey === "other");
  const bought = items
    .filter((i) => i.isChecked)
    .map((i) => ({ category: i.category ? normalizeCategory(i.category) : undefined, totalPrice: (i.actualPrice ?? i.estimatedPrice ?? 0) * i.quantity }));
  const parts = splitByItems(pence, bought, pockets, groceries).map((p) => ({ pocketId: p.pocketId as Id<"pockets"> | undefined, pence: p.pence }));
  const merchant = shopMerchant(list, items);
  const now = Date.now();

  // The bank line for this shop may have arrived first: it is the same money
  // Only this person's own bank lines: in a joint space each member's statement is theirs
  const banked = nearby.filter((e) => (e.source === "import" || e.source === "bank") && !e.listId && !e.receiptId && (!e.addedBy || e.addedBy === userId));
  const twin = findTwin({ day, direction: "out", pence, merchant, source: "manual" }, banked);
  if (twin) {
    await ctx.db.patch(twin._id, { listId: list._id, parts, transfer: undefined, updatedAt: now });
    await recloseDay(ctx, space._id, twin.day);
    return true;
  }

  await ctx.db.insert("moneyEntries", {
    spaceId: space._id, addedBy: userId, day, direction: "out", pence,
    merchant, parts, source: "manual", listId: list._id, typedPence: pence,
    createdAt: now, updatedAt: now,
  });
  await recloseDay(ctx, space._id, day);
  return true;
}

/**
 * Called when a shop is finished. Says whether the total will be recorded, and
 * hands the writing to its own transaction so a money failure can never stop or
 * undo finishing the shop (the same reason receipts do it).
 */
export async function queueShopSpend(
  ctx: MutationCtx,
  userId: Id<"users">,
  list: Doc<"shoppingLists">,
  pence: number
): Promise<"queued" | "invalid" | "setup" | "duplicate" | "failed"> {
  const target = await shopTarget(ctx, userId, list, pence);
  if (!target.ok) return target.skipped;
  try {
    await ctx.scheduler.runAfter(0, internal.money.shop.recordShop, { userId, listId: list._id, pence });
    return "queued";
  } catch (error) {
    console.error("Pockets could not record a shop:", error);
    return "failed";
  }
}

export const recordShop = internalMutation({
  args: { userId: v.id("users"), listId: v.id("shoppingLists"), pence: v.number() },
  handler: async (ctx, args) => {
    const list = await ctx.db.get(args.listId);
    if (!list) return false;
    const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", args.listId)).collect();
    return recordShopSpend(ctx, args.userId, list, items, args.pence);
  },
});

async function myReceiptMoney(ctx: QueryCtx) {
  const user = await getCurrentUser(ctx);
  const space = user ? await receiptSpaceOf(ctx, user._id) : null;
  const money = space ? await optionalMoney(ctx, space._id) : null;
  return money;
}

/** Whether a finished shop's total can be recorded: this person has pockets taking their shopping. */
export const recordsShops = query({
  args: {},
  handler: async (ctx) => !!(await myReceiptMoney(ctx)),
});

/** For new lists and the pantry: what groceries may still take this week. */
export const groceryWeek = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const money = await myReceiptMoney(ctx);
    if (!money) return null;
    const { cards } = await standing(ctx, money.profile, isDay(args.today) ? args.today : ukDay());
    const groceries = cards.find((c) => c.templateKey === "groceries" && !c.archived && !c.uncapped);
    if (!groceries) return null;
    return { leftPence: Math.min(groceries.week?.leftPence ?? groceries.leftPence, groceries.leftPence) };
  },
});

const RECENT_LIST_DAYS = 14;

/** What the person's open lists are about to take from each pocket. Information only. */
export const planned = query({
  args: { spaceId: v.optional(v.id("moneySpaces")), today: v.string() },
  handler: async (ctx, args) => {
    const money = await myReceiptMoney(ctx);
    // Only the pockets that take this person's shopping have plans against them
    const viewed = await optionalMoney(ctx, args.spaceId);
    if (!money || viewed?.space._id !== money.space._id) return [];
    const pockets = (await pocketsOf(ctx, money.space._id)).filter((p) => !p.archivedDay);
    const groceries = pockets.find((p) => p.templateKey === "groceries");
    const lists = await ctx.db.query("shoppingLists").withIndex("by_user", (q) => q.eq("userId", money.user._id)).collect();
    // The day comes from the caller: a query that reads the clock cannot be cached
    // A day that is not one gives no way to tell how old a list is
    if (!isDay(args.today)) return [];
    const since = new Date(`${addDays(args.today, -RECENT_LIST_DAYS)}T00:00:00Z`).getTime();
    const open = lists.filter((l) => l.status === "active" && l.updatedAt > since);
    const totals = new Map<Id<"pockets">, { pence: number; lists: Set<string> }>();
    for (const list of open) {
      const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", list._id)).collect();
      for (const item of items) {
        const category = item.category ? normalizeCategory(item.category) : undefined;
        const home = pockets.find((p) => category && p.categories.includes(category)) ?? groceries;
        const pence = toPence((item.estimatedPrice ?? 0) * item.quantity);
        if (!home || pence <= 0) continue;
        const total = totals.get(home._id) ?? { pence: 0, lists: new Set<string>() };
        total.pence += pence;
        total.lists.add(list._id);
        totals.set(home._id, total);
      }
    }
    return [...totals].map(([pocketId, t]) => ({ pocketId, pence: t.pence, lists: t.lists.size }));
  },
});

/** After a receipt is saved: which pockets paid for it. */
export const receiptSpend = query({
  args: { receiptId: v.id("receipts"), today: v.string() },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    const receipt = user ? await ctx.db.get(args.receiptId) : null;
    if (!user || !receipt || receipt.userId !== user._id) return null;
    const entry = await ctx.db.query("moneyEntries").withIndex("by_receipt", (q) => q.eq("receiptId", args.receiptId)).first();
    const money = entry ? await optionalMoney(ctx, entry.spaceId) : null;
    if (!entry || !money || money.space._id !== entry.spaceId) return null;
    const { cards } = await standing(ctx, money.profile, isDay(args.today) ? args.today : entry.day);
    return {
      entry,
      spaceId: entry.spaceId,
      parts: entry.parts.map((part) => {
        const card = cards.find((c) => c.pocketId === part.pocketId);
        return {
          pence: part.pence,
          name: card?.name ?? "Not sorted",
          color: card?.color,
          leftPence: card && !card.uncapped ? card.leftPence : undefined,
        };
      }),
    };
  },
});
