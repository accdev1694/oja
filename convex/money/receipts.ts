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
import { findTwin } from "../lib/money/ledger";
import { MAX_PENCE, toPence } from "../lib/money/pence";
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

async function sync(ctx: MutationCtx, receiptId: Id<"receipts">) {
  const receipt = await ctx.db.get(receiptId);
  if (!receipt || receipt.isAdminSeed) return;
  const existing = await entryFor(ctx, receiptId);
  // A receipt already counted stays where it is; a new one goes where its owner chose
  const space = existing ? await ctx.db.get(existing.spaceId) : await receiptSpaceOf(ctx, receipt.userId);
  if (!space) return;
  // Someone who has left a space no longer changes what it recorded
  if (existing && !(await stillIn(ctx, receipt.userId, space._id))) return;
  const profile = await profileOf(ctx, space._id);
  if (!profile) return;
  if (receipt.isHidden) return;
  if (receipt.processingStatus !== "completed") return;

  const pence = toPence(receipt.total);
  const day = ukDay(receipt.purchaseDate);
  if (!(pence > 0) || pence > MAX_PENCE || day < profile.startDay) return;
  const merchant = receipt.storeName.slice(0, 80);
  const now = Date.now();
  const parts = await partsFor(ctx, space._id, receipt, pence);

  const nearby = await entriesBetween(ctx, space._id, addDays(day, -3), addDays(day, 3));
  // A till total typed when the list was finished: the receipt is the better record
  const till = receipt.listId ? nearby.find((e) => e.listId === receipt.listId && !e.receiptId && !e.externalId) : undefined;

  if (existing) {
    if (till && till._id !== existing._id) {
      await ctx.db.delete(till._id);
      await recloseDay(ctx, space._id, till.day);
    }
    // The bank's figure and date are the truth of a line it has confirmed
    if (existing.externalId && existing.pence !== pence) return;
    const moved = existing.externalId ? {} : { day, pence, merchant };
    await ctx.db.patch(existing._id, { ...moved, parts, updatedAt: now });
    await recloseDay(ctx, space._id, existing.day);
    if (day !== existing.day) await recloseDay(ctx, space._id, day);
    return;
  }

  if (till) {
    await ctx.db.patch(till._id, { receiptId, day, pence, merchant, parts, updatedAt: now });
    await recloseDay(ctx, space._id, till.day);
    if (day !== till.day) await recloseDay(ctx, space._id, day);
    return;
  }

  // What another member typed in is their own spend, however alike it looks
  const mine = nearby.filter((e) => e.source !== "manual" || e.addedBy === receipt.userId);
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

async function unlink(ctx: MutationCtx, receiptId: Id<"receipts">) {
  const entry = await entryFor(ctx, receiptId);
  if (!entry) return;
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
export const dropReceiptSpend = (ctx: MutationCtx, receiptId: Id<"receipts">) =>
  later(ctx, () => ctx.scheduler.runAfter(0, internal.money.receipts.dropOne, { receiptId }));

export const syncOne = internalMutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => sync(ctx, args.receiptId),
});

export const dropOne = internalMutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => unlink(ctx, args.receiptId),
});
