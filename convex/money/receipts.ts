/**
 * A scanned receipt is a spend, already broken down by what was bought. It is
 * shared out across pockets by its lines, and joined to the bank's line for the
 * same payment so the money counts once.
 */

import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, MutationCtx } from "../_generated/server";
import { choosePocket, Part, splitByItems } from "../lib/money/categorize";
import { closeFigures, daysApart, findTwin, samePayee } from "../lib/money/ledger";
import { apportion, MAX_PENCE, toPence } from "../lib/money/pence";
import { addDays, ukDay } from "../lib/money/period";
import { recloseDay } from "./close";
import { entriesBetween, pocketsOf, profileOf, receiptSpaceOf } from "./helpers";
import { rulesOf } from "./record";

const entryFor = (ctx: MutationCtx, receiptId: Id<"receipts">) =>
  ctx.db.query("moneyEntries").withIndex("by_receipt", (q) => q.eq("receiptId", receiptId)).first();

const stillIn = async (ctx: MutationCtx, userId: Id<"users">, spaceId: Id<"moneySpaces">) =>
  !!(await ctx.db.query("moneyMembers").withIndex("by_space_user", (q) => q.eq("spaceId", spaceId).eq("userId", userId)).first());

async function partsFor(ctx: MutationCtx, spaceId: Id<"moneySpaces">, receipt: Doc<"receipts">, pence: number) {
  const pockets = (await pocketsOf(ctx, spaceId)).filter((p) => !p.archivedDay);
  const shop = choosePocket(receipt.storeName, pockets, await rulesOf(ctx, spaceId))
    ?? pockets.find((p) => p.templateKey === "other");
  const parts: Part[] = splitByItems(pence, receipt.items, pockets, shop);
  return parts.map((p) => ({ pocketId: p.pocketId as Id<"pockets"> | undefined, pence: p.pence }));
}

/**
 * The receipts a shop counts: those it already counted (even from someone who has
 * since left), plus new ones of its list from someone in this space. A receipt that
 * has its own line elsewhere, such as a bank line, is never counted twice.
 */
async function receiptsOfList(ctx: MutationCtx, spaceId: Id<"moneySpaces">, shop: Doc<"moneyEntries">, leaving?: Id<"receipts">) {
  const known = new Set<Id<"receipts">>([...(shop.receiptIds ?? []), ...(shop.receiptId ? [shop.receiptId] : [])]);
  const byList = shop.listId
    ? await ctx.db.query("receipts").withIndex("by_list", (q) => q.eq("listId", shop.listId)).collect()
    : [];
  const all = [...byList];
  for (const id of known) {
    if (byList.some((r) => r._id === id)) continue;
    const r = await ctx.db.get(id);
    if (r) all.push(r);
  }
  const counted: Doc<"receipts">[] = [];
  for (const r of all) {
    if (r._id === leaving || r.isHidden || r.isAdminSeed || r.processingStatus !== "completed") continue;
    const pence = toPence(r.total);
    if (!(pence > 0) || pence > MAX_PENCE) continue;
    if (known.has(r._id)) {
      // Counted already: it stays, unless it has since been moved to another list
      if (r.listId && r.listId !== shop.listId) continue;
    } else {
      const own = await entryFor(ctx, r._id);
      if (own && own._id !== shop._id) continue;
      if (!(await stillIn(ctx, r.userId, spaceId))) continue;
      if ((await receiptSpaceOf(ctx, r.userId))?._id !== spaceId) continue;
    }
    counted.push(r);
  }
  return counted;
}

/**
 * A shop that was typed in or paid by the bank is one entry. Its money is the typed
 * figure, or what its receipts add up to if that is more, so it never depends on the
 * order receipts arrive in, and a deleted receipt gives the typed figure back. A
 * bank line keeps its own figure.
 */
async function applyShop(
  ctx: MutationCtx,
  spaceId: Id<"moneySpaces">,
  shop: Doc<"moneyEntries">,
  counted: Doc<"receipts">[],
  fallback?: Doc<"receipts">
) {
  const banked = !!shop.externalId;
  const typed = shop.typedPence ?? shop.pence;
  const total = counted.reduce((n, r) => n + toPence(r.total), 0);
  const figure = banked ? shop.pence : Math.max(typed, total);
  const linked = counted.find((r) => r._id === shop.receiptId) ?? counted[0] ?? fallback;
  const parts = linked
    ? await partsFor(ctx, spaceId, linked, figure)
    : (() => {
        const shares = apportion(figure, shop.parts.map((p) => p.pence));
        const kept = shop.parts.map((p, i) => ({ pocketId: p.pocketId, pence: shares[i] })).filter((p) => p.pence > 0);
        return kept.length ? kept : [{ pocketId: undefined, pence: figure }];
      })();
  await ctx.db.patch(shop._id, {
    receiptId: linked?._id,
    receiptIds: counted.map((r) => r._id),
    parts,
    ...(banked ? {} : { pence: figure, typedPence: typed, source: figure > typed ? ("receipt" as const) : ("manual" as const) }),
    transfer: undefined,
    updatedAt: Date.now(),
  });
  await recloseDay(ctx, spaceId, shop.day);
}

async function settleShop(ctx: MutationCtx, spaceId: Id<"moneySpaces">, shop: Doc<"moneyEntries">, receipt: Doc<"receipts">) {
  // A receipt with a list counts with the list's others; one without counts alone
  const counted = receipt.listId || shop.listId ? await receiptsOfList(ctx, spaceId, shop) : [receipt];
  await applyShop(ctx, spaceId, shop, counted.some((r) => r._id === receipt._id) ? counted : [receipt, ...counted], receipt);
}

async function sync(ctx: MutationCtx, receiptId: Id<"receipts">) {
  const receipt = await ctx.db.get(receiptId);
  if (!receipt || receipt.isAdminSeed) return;
  let existing = await entryFor(ctx, receiptId);
  // A receipt moved to another list leaves the shop that counted it
  if (existing?.listId && receipt.listId && existing.listId !== receipt.listId) {
    await unlink(ctx, receiptId, existing.listId);
    existing = await entryFor(ctx, receiptId);
  }
  // A receipt already counted stays where it is; a new one goes where its owner chose
  const space = existing ? await ctx.db.get(existing.spaceId) : await receiptSpaceOf(ctx, receipt.userId);
  if (!space) return;
  // Someone who has left a space no longer changes what it recorded
  if (existing && !(await stillIn(ctx, receipt.userId, space._id))) return;
  const profile = await profileOf(ctx, space._id);
  if (!profile) return;
  // A receipt that is hidden or no longer finished gives its money back
  if (receipt.isHidden || receipt.processingStatus !== "completed") return unlink(ctx, receiptId, receipt.listId);

  const pence = toPence(receipt.total);
  const day = ukDay(receipt.purchaseDate);
  if (!(pence > 0) || pence > MAX_PENCE || day < profile.startDay) return;
  const merchant = receipt.storeName.slice(0, 80);
  const now = Date.now();
  const parts = await partsFor(ctx, space._id, receipt, pence);

  const nearby = await entriesBetween(ctx, space._id, addDays(day, -3), addDays(day, 3));

  // The shop this receipt belongs to, when its money was typed in or came from the bank.
  // By its list, whatever the date; failing that (a receipt with no list, such as a
  // partner's), the same person's total at the same shop, a day or less away, for about
  // the same money.
  const byList = receipt.listId
    ? (await ctx.db.query("moneyEntries").withIndex("by_list", (q) => q.eq("listId", receipt.listId)).collect()).find((e) => e.spaceId === space._id)
    : undefined;
  const byFigures = receipt.listId || existing
    ? undefined
    : nearby
        .filter((e) => e.listId && !e.receiptId && e.direction === "out" && e.addedBy === receipt.userId && closeFigures(e.pence, pence) && daysApart(e.day, day) <= 1 && samePayee(e.merchant, merchant))
        .sort((a, b) => Math.abs(a.pence - pence) - Math.abs(b.pence - pence) || daysApart(a.day, day) - daysApart(b.day, day))[0];
  const shop = existing?.listId ? existing : byList ?? byFigures;
  // A line of its own that is a bank line or the user's own entry is never folded into a shop
  const alone = !existing || existing._id === shop?._id || (existing.source === "receipt" && !existing.externalId);
  if (shop && alone) {
    await settleShop(ctx, space._id, shop, receipt);
    if (existing && existing._id !== shop._id) {
      await ctx.db.delete(existing._id);
      await recloseDay(ctx, space._id, existing.day);
    }
    return;
  }

  if (existing) {
    // The bank's figure and date are the truth of a line it has confirmed
    const banked = !!existing.externalId;
    await ctx.db.patch(existing._id, {
      ...(banked ? {} : { day, pence, merchant }),
      parts: banked && existing.pence !== pence ? await partsFor(ctx, space._id, receipt, existing.pence) : parts,
      updatedAt: now,
    });
    await recloseDay(ctx, space._id, existing.day);
    if (!banked && day !== existing.day) await recloseDay(ctx, space._id, day);
    return;
  }

  // What another member typed in is their own spend, however alike it looks
  const mine = nearby.filter((e) => !e.listId && (e.source !== "manual" || e.addedBy === receipt.userId));
  const twin = findTwin({ day, direction: "out", pence, merchant, source: "receipt" }, mine);
  if (twin) {
    await ctx.db.patch(twin._id, { receiptId, parts, transfer: undefined, updatedAt: now });
    await recloseDay(ctx, space._id, twin.day);
    return;
  }
  await ctx.db.insert("moneyEntries", {
    spaceId: space._id, addedBy: receipt.userId, day, direction: "out", pence, merchant, parts,
    source: "receipt", receiptId, createdAt: now, updatedAt: now,
  });
  await recloseDay(ctx, space._id, day);
}

async function unlink(ctx: MutationCtx, receiptId: Id<"receipts">, listId?: Id<"shoppingLists">, movedOn = false) {
  const entry = await entryFor(ctx, receiptId);
  // A shop that was typed in or banked stays: it gives back its typed figure, or moves to another of its receipts
  const rows = entry?.listId
    ? [entry]
    : listId
      ? (await ctx.db.query("moneyEntries").withIndex("by_list", (q) => q.eq("listId", listId)).collect())
          .filter((e) => (e.receiptIds ?? []).includes(receiptId) || (!entry && e.receiptId === receiptId))
      : [];
  for (const row of rows) {
    // Someone who has left a space no longer changes what it recorded
    const owner = movedOn ? (await ctx.db.get(receiptId))?.userId : undefined;
    if (owner && !(await stillIn(ctx, owner, row.spaceId))) continue;
    const counted = await receiptsOfList(ctx, row.spaceId, row, receiptId);
    await applyShop(ctx, row.spaceId, { ...row, receiptId: row.receiptId === receiptId ? undefined : row.receiptId }, counted);
  }
  if (movedOn || !entry || entry.listId) return;
  const receipt = await ctx.db.get(receiptId);
  const gone = receipt ? !(await stillIn(ctx, receipt.userId, entry.spaceId)) : false;
  // A line the bank or the user also recorded stays; only the receipt leaves it
  if (entry.source === "receipt" && !entry.externalId && !gone) await ctx.db.delete(entry._id);
  else await ctx.db.patch(entry._id, { receiptId: undefined, updatedAt: Date.now() });
  await recloseDay(ctx, entry.spaceId, entry.day);
}

/**
 * Money tracking runs in its own transaction, after the receipt is saved, so
 * a failure or a heavy ledger can never stop or half-undo a receipt.
 */
const later = async (ctx: MutationCtx, run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    console.error("Pockets could not follow a receipt:", error);
  }
};

export const syncReceiptSpend = (ctx: MutationCtx, receiptId: Id<"receipts">) =>
  later(ctx, () => ctx.scheduler.runAfter(0, internal.money.receipts.syncOne, { receiptId }));
/** A receipt has been linked to another list: the shop that counted it lets it go */
export const leaveShop = (ctx: MutationCtx, receiptId: Id<"receipts">, oldListId: Id<"shoppingLists">) =>
  later(ctx, () => ctx.scheduler.runAfter(0, internal.money.receipts.dropOne, { receiptId, listId: oldListId, movedOn: true }));
export const dropReceiptSpend = (ctx: MutationCtx, receiptId: Id<"receipts">) =>
  later(ctx, async () => {
    // Read its list now: the receipt may be deleted before the money catches up
    const listId = (await ctx.db.get(receiptId))?.listId;
    await ctx.scheduler.runAfter(0, internal.money.receipts.dropOne, { receiptId, listId });
  });

export const syncOne = internalMutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => sync(ctx, args.receiptId),
});

export const dropOne = internalMutation({
  args: { receiptId: v.id("receipts"), listId: v.optional(v.id("shoppingLists")), movedOn: v.optional(v.boolean()) },
  handler: async (ctx, args) => unlink(ctx, args.receiptId, args.listId, args.movedOn),
});
