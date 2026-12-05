/** A scan with no readable receipt number or date is sent back once for a clearer photo. */

import { v } from "convex/values";
import { ActionCtx, internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";

const WINDOW_MS = 60 * 60 * 1000;

/**
 * True the first time, so the scan is refused. A second try with the same total is let
 * through: some receipts print no number, and without one it is saved with no points.
 */
export const askOnce = internalMutation({
  args: { clerkId: v.string(), total: v.number() },
  handler: async (ctx, { clerkId, total }): Promise<boolean> => {
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).unique();
    if (!user) return false;
    const now = Date.now();
    const asked = await ctx.db.query("receiptRetakes").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    let again = false;
    for (const earlier of asked) {
      const fresh = now - earlier.createdAt <= WINDOW_MS;
      const match = fresh && !again && Math.abs(earlier.total - total) < 0.01;
      if (match) again = true;
      if (match || !fresh) await ctx.db.delete(earlier._id);
    }
    if (!again) await ctx.db.insert("receiptRetakes", { userId: user._id, total, createdAt: now });
    return !again;
  },
});

export function retakeMessage(missing: string): string {
  return `We couldn't read the ${missing}. Take the photo again with it clearly visible. If your receipt doesn't print it, scan once more and it will be saved without points.`;
}

/** The message to send the photo back with, if it needs taking again. */
export async function retakeRejection(
  ctx: ActionCtx,
  args: { clerkId: string; total: number; receiptNumber?: string; purchaseDate: string }
): Promise<string | undefined> {
  const missing = [!args.receiptNumber && "receipt number", !args.purchaseDate && "date"].filter(Boolean).join(" or ");
  if (!missing) return undefined;
  const ask: boolean = await ctx.runMutation(internal.receipts.retakes.askOnce, { clerkId: args.clerkId, total: args.total });
  return ask ? retakeMessage(missing) : undefined;
}
