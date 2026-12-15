/** Where shopping meets pockets: a shop paid without a receipt, and what open lists still need. */

import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { MutationCtx, query, QueryCtx } from "../_generated/server";
import { getCurrentUser } from "../lib/auth";
import { normalizeCategory } from "../lib/categoryNormalizer";
import { splitByItems } from "../lib/money/categorize";
import { MAX_PENCE, toPence } from "../lib/money/pence";
import { addDays, isDay, ukDay } from "../lib/money/period";
import { recloseDay } from "./close";
import { entriesBetween, optionalMoney, pocketsOf, profileOf, receiptSpaceOf } from "./helpers";
import { standing } from "./overview";

/**
 * Records what a finished list cost when no receipt was scanned. Does nothing
 * without pockets, or when this shop is already in the ledger.
 */
export async function recordShopSpend(
  ctx: MutationCtx,
  userId: Id<"users">,
  list: Doc<"shoppingLists">,
  items: Doc<"listItems">[],
  pence: number
): Promise<boolean> {
  if (!Number.isInteger(pence) || pence <= 0 || pence > MAX_PENCE) return false;
  const space = await receiptSpaceOf(ctx, userId);
  const profile = space ? await profileOf(ctx, space._id) : null;
  if (!space || !profile) return false;

  const day = ukDay();
  const nearby = await entriesBetween(ctx, space._id, addDays(day, -3), addDays(day, 1));
  for (const entry of nearby) {
    if (entry.listId === list._id) return false;
    if (!entry.receiptId) continue;
    // A receipt for this list, or one for the same money today, is this shop
    if (entry.pence === pence && entry.day === day) return false;
    if ((await ctx.db.get(entry.receiptId))?.listId === list._id) return false;
  }

  const pockets = (await pocketsOf(ctx, space._id)).filter((p) => !p.archivedDay);
  const groceries = pockets.find((p) => p.templateKey === "groceries") ?? pockets.find((p) => p.templateKey === "other");
  const bought = items
    .filter((i) => i.isChecked)
    .map((i) => ({ category: i.category ? normalizeCategory(i.category) : undefined, totalPrice: (i.actualPrice ?? i.estimatedPrice ?? 0) * i.quantity }));
  const parts = splitByItems(pence, bought, pockets, groceries).map((p) => ({ pocketId: p.pocketId as Id<"pockets"> | undefined, pence: p.pence }));
  const now = Date.now();
  await ctx.db.insert("moneyEntries", {
    spaceId: space._id, addedBy: userId, day, direction: "out", pence,
    merchant: (list.storeName ?? "Shopping").slice(0, 80), parts, source: "manual", listId: list._id,
    createdAt: now, updatedAt: now,
  });
  await recloseDay(ctx, space._id, day);
  return true;
}

async function myReceiptMoney(ctx: QueryCtx) {
  const user = await getCurrentUser(ctx);
  const space = user ? await receiptSpaceOf(ctx, user._id) : null;
  const money = space ? await optionalMoney(ctx, space._id) : null;
  return money;
}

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

const RECENT_LIST_MS = 14 * 24 * 60 * 60 * 1000;

/** What the person's open lists are about to take from each pocket. Information only. */
export const planned = query({
  args: { spaceId: v.optional(v.id("moneySpaces")) },
  handler: async (ctx, args) => {
    const money = await myReceiptMoney(ctx);
    // Only the pockets that take this person's shopping have plans against them
    const viewed = await optionalMoney(ctx, args.spaceId);
    if (!money || viewed?.space._id !== money.space._id) return [];
    const pockets = (await pocketsOf(ctx, money.space._id)).filter((p) => !p.archivedDay);
    const groceries = pockets.find((p) => p.templateKey === "groceries");
    const lists = await ctx.db.query("shoppingLists").withIndex("by_user", (q) => q.eq("userId", money.user._id)).collect();
    const open = lists.filter((l) => l.status === "active" && l.updatedAt > Date.now() - RECENT_LIST_MS);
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
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    const receipt = user ? await ctx.db.get(args.receiptId) : null;
    if (!user || !receipt || receipt.userId !== user._id) return null;
    const entry = await ctx.db.query("moneyEntries").withIndex("by_receipt", (q) => q.eq("receiptId", args.receiptId)).first();
    const money = entry ? await optionalMoney(ctx, entry.spaceId) : null;
    if (!entry || !money || money.space._id !== entry.spaceId) return null;
    const { cards } = await standing(ctx, money.profile, ukDay());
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
