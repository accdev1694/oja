/** Stops a receipt the user has already saved from being saved a second time. */

import { v } from "convex/values";
import { ActionCtx, internalQuery, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { isSameReceipt } from "../lib/receiptValidation";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SavedReceipt {
  storeName: string;
  total: number;
  purchaseDate: number;
}

const scanned = {
  imageHash: v.string(),
  storeName: v.string(),
  total: v.number(),
  purchaseDate: v.string(), // "" when it could not be read
  receiptNumber: v.optional(v.string()),
  purchaseTime: v.optional(v.string()),
};

/** A deleted receipt does not count, so it can be scanned again. */
async function stillSaved(ctx: QueryCtx, userId: Id<"users">, receiptId: Id<"receipts">) {
  const receipt = await ctx.db.get(receiptId);
  return receipt && receipt.userId === userId && !receipt.isHidden ? receipt : null;
}

export const findSaved = internalQuery({
  args: { clerkId: v.string(), ...scanned },
  handler: async (ctx, { clerkId, imageHash, ...read }): Promise<SavedReceipt | null> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return null;

    const samePhoto = await ctx.db.query("receiptHashes").withIndex("by_hash", (q) => q.eq("imageHash", imageHash)).first();
    if (samePhoto?.userId === user._id) {
      const receipt = await stillSaved(ctx, user._id, samePhoto.receiptId);
      if (receipt) return { storeName: receipt.storeName, total: receipt.total, purchaseDate: receipt.purchaseDate };
    }

    // A new photo is recognised by what is printed, so the shop and date must be readable
    if (!read.purchaseDate || read.storeName === "Unknown Store") return null;
    const dayStart = Date.parse(read.purchaseDate.slice(0, 10));
    const sameDay = await ctx.db
      .query("receiptHashes")
      .withIndex("by_user_and_date", (q) =>
        q.eq("userId", user._id).gte("receiptDate", dayStart).lt("receiptDate", dayStart + DAY_MS)
      )
      .collect();
    for (const seen of sameDay) {
      const before = {
        storeName: seen.storeName,
        total: seen.totalAmount,
        purchaseDate: seen.receiptDate,
        receiptNumber: seen.receiptNumber,
        purchaseTime: seen.purchaseTime,
      };
      if (!isSameReceipt(before, read)) continue;
      const receipt = await stillSaved(ctx, user._id, seen.receiptId);
      if (receipt) return { storeName: receipt.storeName, total: receipt.total, purchaseDate: receipt.purchaseDate };
    }
    return null;
  },
});

export function alreadyScannedMessage(saved: SavedReceipt): string {
  const date = new Date(saved.purchaseDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return `You've already scanned this receipt (${saved.storeName}, £${saved.total.toFixed(2)}, ${date}).`;
}

/**
 * The message to refuse a scan with, if this receipt is already saved. The return
 * type is written out so the calling action does not take its type from itself.
 */
export async function duplicateRejection(
  ctx: ActionCtx,
  args: {
    clerkId: string;
    imageHash: string;
    storeName: string;
    total: number;
    purchaseDate: string;
    receiptNumber?: string;
    purchaseTime?: string;
  }
): Promise<string | undefined> {
  const saved: SavedReceipt | null = await ctx.runQuery(internal.receipts.duplicates.findSaved, args);
  return saved ? alreadyScannedMessage(saved) : undefined;
}
