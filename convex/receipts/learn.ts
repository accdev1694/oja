/**
 * What a scan teaches: the shopper's price history, their list prices and the
 * lines still to be matched. It runs on the server for every completed receipt,
 * so nothing depends on a button being pressed.
 */

import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, MutationCtx } from "../_generated/server";
import { improveArchivedFrom, refreshActiveFrom } from "../currentPrices/refresh";
import { bumpStreak } from "../insights/streaks";
import { matchReceipt } from "../itemMatching/process";
import { saveOwnHistory } from "./history";

/** In its own transaction, so a failure here can never stop a receipt being saved. */
export async function learnReceipt(ctx: MutationCtx, receiptId: Id<"receipts">) {
  try {
    await ctx.scheduler.runAfter(0, internal.receipts.learn.run, { receiptId });
  } catch (error) {
    console.error("Could not queue learning from a receipt:", error);
  }
}

export const run = internalMutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt || receipt.processingStatus !== "completed" || receipt.isAdminSeed) return;
    // A hidden receipt has its rows taken out again
    await saveOwnHistory(ctx, receipt);
    if (receipt.isHidden || receipt.learnedAt) return;
    // Matching reads far more, so it must not be able to roll the history back
    await ctx.scheduler.runAfter(0, internal.receipts.learn.apply, args);
  },
});

export const apply = internalMutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt || receipt.isHidden || receipt.learnedAt) return;

    await ctx.db.patch(receipt._id, { learnedAt: Date.now() });
    await matchReceipt(ctx, receipt.userId, receipt, true);
    await refreshActiveFrom(ctx, receipt.userId, receipt);
    await improveArchivedFrom(ctx, receipt.userId, receipt);
    await bumpStreak(ctx, receipt.userId, "receipt_scanner");
  },
});
