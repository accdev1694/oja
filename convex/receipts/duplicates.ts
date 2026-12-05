/** Stops a receipt the user has already saved from being saved a second time. */

import { v } from "convex/values";
import { ActionCtx, internalQuery, QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { compareReceipts, numberKey, ReceiptIdentity } from "../lib/receiptMatch";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SAME_NUMBER = 50;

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

const summary = (receipt: Doc<"receipts">): SavedReceipt => ({
  storeName: receipt.storeName,
  total: receipt.total,
  purchaseDate: receipt.purchaseDate,
});

const identityOf = (receipt: Doc<"receipts">): ReceiptIdentity => ({
  storeName: receipt.storeName,
  total: receipt.total,
  purchaseDate: receipt.purchaseDate,
  receiptNumber: receipt.details?.receiptNumber,
  purchaseTime: receipt.details?.purchaseTime,
});

const dayStartOf = (date: string | number) => Math.floor(new Date(date).getTime() / DAY_MS) * DAY_MS;

/** The user's own saved receipts, bought on the same day, that are this one. */
export async function savedMatches(ctx: QueryCtx, userId: Id<"users">, read: ReceiptIdentity) {
  if (!read.purchaseDate) return [];
  const dayStart = dayStartOf(read.purchaseDate);
  const sameDay = await ctx.db
    .query("receipts")
    .withIndex("by_user_date", (q) => q.eq("userId", userId).gte("purchaseDate", dayStart).lt("purchaseDate", dayStart + DAY_MS))
    .collect();
  return sameDay.filter((receipt) => !receipt.isHidden && compareReceipts(identityOf(receipt), read) === "same");
}

/** What was read when each receipt was scanned, in case it has been edited since. */
async function scannedMatch(ctx: QueryCtx, userId: Id<"users">, read: ReceiptIdentity) {
  const records: Doc<"receiptHashes">[] = [];
  if (read.purchaseDate) {
    const dayStart = dayStartOf(read.purchaseDate);
    records.push(
      ...(await ctx.db
        .query("receiptHashes")
        .withIndex("by_user_and_date", (q) => q.eq("userId", userId).gte("receiptDate", dayStart).lt("receiptDate", dayStart + DAY_MS))
        .collect())
    );
  }
  // By printed number on any date, in case a date was misread
  const key = numberKey(read.receiptNumber);
  if (key) {
    records.push(
      ...(await ctx.db
        .query("receiptHashes")
        .withIndex("by_user_and_number", (q) => q.eq("userId", userId).eq("numberKey", key))
        .take(MAX_SAME_NUMBER))
    );
  }
  for (const seen of records) {
    const before = {
      storeName: seen.storeName,
      total: seen.totalAmount,
      purchaseDate: seen.receiptDate,
      receiptNumber: seen.receiptNumber,
      purchaseTime: seen.purchaseTime,
    };
    if (compareReceipts(before, read) !== "same") continue;
    const receipt = await stillSaved(ctx, userId, seen.receiptId);
    if (receipt) return receipt;
  }
  return null;
}

export const findSaved = internalQuery({
  args: { clerkId: v.string(), ...scanned },
  handler: async (ctx, { clerkId, imageHash, ...read }): Promise<SavedReceipt | null> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return null;

    // The identical photo, including one saved again after a delete (which has no scan record)
    const samePhoto = await ctx.db.query("receipts").withIndex("by_hash", (q) => q.eq("imageHash", imageHash)).collect();
    const copy = samePhoto.find((receipt) => receipt.userId === user._id && !receipt.isHidden);
    if (copy) return summary(copy);

    // A new photo is recognised by what is printed, so the shop must be readable
    if (read.storeName === "Unknown Store") return null;
    const [saved] = await savedMatches(ctx, user._id, read);
    if (saved) return summary(saved);
    const earlier = await scannedMatch(ctx, user._id, read);
    return earlier ? summary(earlier) : null;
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
