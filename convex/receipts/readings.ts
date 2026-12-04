import { v } from "convex/values";
import { internalMutation, MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { receiptReadingFields } from "../schema/receipts";

const STALE_MS = 24 * 60 * 60 * 1000;

export const save = internalMutation({
  args: { clerkId: v.string(), imageStorageId: v.string(), ...receiptReadingFields },
  handler: async (ctx, { clerkId, ...reading }) => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return;
    // Replaces an earlier read of this photo, and drops any never saved
    const waiting = await ctx.db.query("receiptReadings").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    const now = Date.now();
    for (const old of waiting) {
      if (old.imageStorageId === reading.imageStorageId || now - old.createdAt > STALE_MS) await ctx.db.delete(old._id);
    }
    await ctx.db.insert("receiptReadings", { ...reading, userId: user._id, createdAt: now });
  },
});

/** Hands this user's reading of the photo to the receipt being saved, once. */
export async function takeReading(ctx: MutationCtx, userId: Id<"users">, imageStorageId: string) {
  const found = await ctx.db
    .query("receiptReadings")
    .withIndex("by_storage", (q) => q.eq("imageStorageId", imageStorageId))
    .collect();
  const mine = found.filter((reading) => reading.userId === userId);
  for (const reading of mine) await ctx.db.delete(reading._id);
  return mine[mine.length - 1];
}
