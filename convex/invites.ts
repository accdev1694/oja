/**
 * One door for every invite code: a friend's Oja code, a shared list, or joint money.
 * Each kind keeps its own table and its own rules; this only finds out which one a code is
 * and hands it to the function that already enforces them. A code that matches more than
 * one kind is refused, never guessed.
 */

import { ConvexError, v } from "convex/values";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { mutation, query, QueryCtx } from "./_generated/server";
import { requireCurrentUser } from "./lib/auth";

type Found = { kind: "referral" | "list" | "space"; title: string; from: string; /** Why this person cannot use it */ blocked?: string };

const normalise = (code: string) => code.trim().toUpperCase();

async function nameOf(ctx: QueryCtx, userId: Id<"users">) {
  return (await ctx.db.get(userId))?.name ?? "A friend";
}

async function find(ctx: QueryCtx, code: string, userId: Id<"users">): Promise<Found[]> {
  const now = Date.now();
  const found: Found[] = [];

  const referral = await ctx.db.query("referralCodes").withIndex("by_code", (q) => q.eq("code", code)).first();
  if (referral) found.push({ kind: "referral", title: "Oja", from: await nameOf(ctx, referral.userId) });

  const list = await ctx.db.query("inviteCodes").withIndex("by_code", (q) => q.eq("code", code)).unique();
  if (list && list.isActive && list.expiresAt >= now) {
    const target = await ctx.db.get(list.listId);
    if (target) {
      const partner = await ctx.db.query("listPartners").withIndex("by_list_user", (q) => q.eq("listId", target._id).eq("userId", userId)).unique();
      found.push({
        kind: "list", title: target.name, from: await nameOf(ctx, list.createdBy),
        blocked: target.userId === userId ? "That is your own list" : partner ? "You are already on this list" : undefined,
      });
    }
  }

  const space = await ctx.db.query("moneyInvites").withIndex("by_code", (q) => q.eq("code", code)).unique();
  if (space && space.isActive && space.expiresAt >= now) {
    const target = await ctx.db.get(space.spaceId);
    if (target && target.kind === "joint") {
      const member = (id: Id<"users">) => ctx.db.query("moneyMembers").withIndex("by_space_user", (q) => q.eq("spaceId", target._id).eq("userId", id)).first();
      // A code only works while the person who made it is still in the space
      if (await member(space.createdBy)) {
        found.push({ kind: "space", title: target.name, from: await nameOf(ctx, space.createdBy), blocked: (await member(userId)) ? "You are already in this space" : undefined });
      }
    }
  }
  return found;
}

function only(found: Found[]): Found {
  if (found.length === 0) throw new ConvexError("Invalid or expired invite code");
  if (found.length > 1) throw new ConvexError("That code is ambiguous. Ask for a new one.");
  if (found[0].blocked) throw new ConvexError(found[0].blocked);
  return found[0];
}

/** What a code is for, so the app can say so before anything is joined. */
export const preview = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    return only(await find(ctx, normalise(args.code), user._id));
  },
});

/** Uses a code of any kind. */
export const redeem = mutation({
  args: { code: v.string() },
  handler: async (ctx, args): Promise<{ kind: Found["kind"]; listId?: Id<"shoppingLists">; spaceId?: Id<"moneySpaces"> }> => {
    const user = await requireCurrentUser(ctx);
    const code = normalise(args.code);
    const match = only(await find(ctx, code, user._id));
    if (match.kind === "referral") {
      await ctx.runMutation(api.referrals.applyReferralCode, { code });
      return { kind: "referral" };
    }
    if (match.kind === "list") {
      const { listId } = await ctx.runMutation(api.partners.acceptInvite, { code });
      return { kind: "list", listId };
    }
    const { spaceId } = await ctx.runMutation(api.money.spaces.acceptInvite, { code });
    return { kind: "space", spaceId };
  },
});
