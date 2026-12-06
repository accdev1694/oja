/** Removes everything one user keeps in pockets, for account deletion and reset. */

import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export async function purgeMoney(ctx: MutationCtx, userId: Id<"users">) {
  const rows = [
    ...(await ctx.db.query("moneyEntries").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("payeeRules").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("pocketMoves").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("periodCloses").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("savingsMoves").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("pockets").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("moneyHouseholds").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
    ...(await ctx.db.query("moneyProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).collect()),
  ];
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}
