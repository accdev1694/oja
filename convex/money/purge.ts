/** Removing money data: a whole space, or one person's part in their spaces. */

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { spacesOf } from "./helpers";

/** Everything a space keeps, the space itself included. */
export async function purgeSpace(ctx: MutationCtx, spaceId: Id<"moneySpaces">) {
  const rows = [
    ...(await ctx.db.query("moneyEntries").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("payeeRules").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("pocketMoves").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("periodCloses").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("savingsMoves").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("pockets").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("moneyHouseholds").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("moneyProfiles").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("moneyMembers").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
    ...(await ctx.db.query("moneyInvites").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect()),
  ];
  for (const row of rows) await ctx.db.delete(row._id);
  await ctx.db.delete(spaceId);
  return rows.length + 1;
}

/**
 * Takes one person out of a joint space, for leaving, being removed or deleting
 * an account: their invites stop working, their receipts go back to their own
 * pockets, the creator role passes on, and the last one out closes the space.
 */
export async function departSpace(ctx: MutationCtx, member: Doc<"moneyMembers">) {
  const spaceId = member.spaceId;
  await ctx.db.delete(member._id);
  const invites = await ctx.db.query("moneyInvites").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
  for (const invite of invites) {
    if (invite.createdBy === member.userId && invite.isActive) await ctx.db.patch(invite._id, { isActive: false });
  }
  if (member.takesReceipts) {
    const own = (await spacesOf(ctx, member.userId)).find((s) => s.space.kind === "personal");
    if (own) await ctx.db.patch(own.member._id, { takesReceipts: true });
  }
  const rest = await ctx.db.query("moneyMembers").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
  if (rest.length === 0) {
    await purgeSpace(ctx, spaceId);
    return { closed: true };
  }
  const space = await ctx.db.get(spaceId);
  if (space && space.createdBy === member.userId) {
    // Whoever has been in longest takes over looking after it
    const next = rest.reduce((a, b) => (a.joinedAt <= b.joinedAt ? a : b));
    await ctx.db.patch(spaceId, { createdBy: next.userId });
  }
  return { closed: false };
}

/**
 * For account deletion and reset. A person's own space goes with them. A joint
 * space stays for the others, and is removed only when no one is left in it.
 */
export async function purgeMoney(ctx: MutationCtx, userId: Id<"users">) {
  let removed = 0;
  const mine = await ctx.db.query("moneyMembers").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  for (const member of mine) {
    const space = await ctx.db.get(member.spaceId);
    if (!space) {
      await ctx.db.delete(member._id);
    } else if (space.kind === "personal") {
      removed += await purgeSpace(ctx, space._id);
    } else {
      await departSpace(ctx, member);
      removed++;
    }
  }
  return removed;
}
