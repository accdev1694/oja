import { v } from "convex/values";
import { mutation } from "../_generated/server";
import { savedMatches } from "./duplicates";

export function generateFingerprint(storeName: string, total: number, purchaseDate: number): string {
  const day = new Date(purchaseDate).toISOString().split("T")[0];
  const normStore = storeName.toLowerCase().trim();
  const normTotal = total.toFixed(2);
  return `${normStore}|${normTotal}|${day}`;
}

export const checkDuplicate = mutation({
  args: {
    receiptId: v.id("receipts"),
    storeName: v.string(),
    total: v.number(),
    purchaseDate: v.number(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique();
    if (!user) throw new Error("User not found");

    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt || receipt.userId !== user._id) throw new Error("Unauthorized");
    if (args.storeName === "Unknown Store") return { isDuplicate: false };

    // Same rule as at scan time. Only an earlier copy counts, so the original can still be saved
    const matches = await savedMatches(ctx, user._id, {
      storeName: args.storeName,
      total: args.total,
      purchaseDate: args.purchaseDate,
      receiptNumber: receipt.details?.receiptNumber,
      purchaseTime: receipt.details?.purchaseTime,
    });
    const existing = matches.find((other) => other._id !== receipt._id && other.createdAt < receipt.createdAt);
    if (!existing) return { isDuplicate: false };
    return { isDuplicate: true, existingReceipt: { id: existing._id, storeName: existing.storeName, total: existing.total, date: existing.purchaseDate } };
  },
});
