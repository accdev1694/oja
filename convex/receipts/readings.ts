import { v } from "convex/values";
import { internalMutation, MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { receiptDetailsValidator } from "../schema/receipts";

export const save = internalMutation({
  args: { clerkId: v.string(), imageStorageId: v.string(), details: receiptDetailsValidator },
  handler: async (ctx, args) => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId)).unique();
    if (!user) return;
    await ctx.db.insert("receiptReadings", {
      userId: user._id,
      imageStorageId: args.imageStorageId,
      details: args.details,
      createdAt: Date.now(),
    });
  },
});

/** Hands the details for this photo to the receipt being saved. */
export async function takeReading(ctx: MutationCtx, userId: Id<"users">, imageStorageId: string) {
  const reading = await ctx.db
    .query("receiptReadings")
    .withIndex("by_storage", (q) => q.eq("imageStorageId", imageStorageId))
    .first();
  if (!reading || reading.userId !== userId) return undefined;
  await ctx.db.delete(reading._id);
  return reading.details;
}
