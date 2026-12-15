/** Joint money: a shared space people join by invite code, next to their own pockets. */

import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, query } from "../_generated/server";
import { requireCurrentUser } from "../lib/auth";
import { requireFeature } from "../lib/featureGating";
import { beginArgs, beginSpace } from "./begin";
import { profileOf, spacesOf } from "./helpers";
import { departSpace } from "./purge";

export const MOST_MEMBERS = 6;
const MOST_JOINT = 3;
const WEEK = 7 * 24 * 60 * 60 * 1000;

const cleanName = (name: string) => {
  const value = name.trim().replace(/\s+/g, " ").slice(0, 30);
  if (!value) throw new Error("Give your joint space a name");
  return value;
};

/** Premium is for the person who starts sharing, as with list partners. */
async function requirePartnerMode(ctx: Parameters<typeof requireFeature>[0], userId: Id<"users">) {
  const access = await requireFeature(ctx, userId, "partnerMode");
  if (!access.allowed) throw new Error(access.reason ?? "Sharing money requires Premium");
}

function newCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => chars[byte % chars.length]).join("");
}

async function memberRows(ctx: Parameters<typeof spacesOf>[0], spaceId: Id<"moneySpaces">) {
  return await ctx.db.query("moneyMembers").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
}

async function mustBeIn(ctx: Parameters<typeof spacesOf>[0], userId: Id<"users">, spaceId: Id<"moneySpaces">) {
  const found = (await spacesOf(ctx, userId)).find((s) => s.space._id === spaceId);
  if (!found) throw new Error("You are not in that space");
  return found;
}

/** The spaces to switch between, and whether the person has their own set up. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique();
    if (!user) return null;
    const all = await spacesOf(ctx, user._id);
    const spaces = [];
    for (const { space, member } of all) {
      spaces.push({
        id: space._id,
        kind: space.kind,
        name: space.name,
        takesReceipts: member.takesReceipts,
        members:
          space.kind === "joint"
            ? await Promise.all(
                (await memberRows(ctx, space._id)).map(async (m) => ({ userId: m.userId, name: (await ctx.db.get(m.userId))?.name ?? "Former member" }))
              )
            : [],
        started: !!(await profileOf(ctx, space._id)),
        isCreator: space.createdBy === user._id,
      });
    }
    return { spaces, meId: user._id, hasOwn: all.some((s) => s.space.kind === "personal") };
  },
});

export const createJoint = mutation({
  args: { name: v.string(), ...beginArgs },
  handler: async (ctx, { name, ...rest }) => {
    const user = await requireCurrentUser(ctx);
    await requirePartnerMode(ctx, user._id);
    const joint = (await spacesOf(ctx, user._id)).filter((s) => s.space.kind === "joint");
    if (joint.length >= MOST_JOINT) throw new ConvexError("That is as many joint spaces as can be kept");
    return await beginSpace(ctx, user._id, "joint", cleanName(name), rest);
  },
});

export const rename = mutation({
  args: { spaceId: v.id("moneySpaces"), name: v.string() },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const { space } = await mustBeIn(ctx, user._id, args.spaceId);
    if (space.kind === "personal") throw new Error("Your own pockets keep their name");
    await ctx.db.patch(space._id, { name: cleanName(args.name) });
  },
});

export const createInvite = mutation({
  args: { spaceId: v.id("moneySpaces") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const { space } = await mustBeIn(ctx, user._id, args.spaceId);
    if (space.kind !== "joint") throw new Error("Only a joint space can be shared");
    await requirePartnerMode(ctx, user._id);
    const now = Date.now();
    const waiting = (await ctx.db.query("moneyInvites").withIndex("by_space", (q) => q.eq("spaceId", space._id)).collect())
      .filter((i) => i.isActive && i.expiresAt > now);
    // Invites held out count, so a space can never grow past its limit
    if ((await memberRows(ctx, space._id)).length + waiting.length >= MOST_MEMBERS) {
      throw new Error(`A joint space has room for ${MOST_MEMBERS} people`);
    }
    let code = newCode();
    // A code is never reused: used and expired ones stay on record
    while (await ctx.db.query("moneyInvites").withIndex("by_code", (q) => q.eq("code", code)).first()) code = newCode();
    const expiresAt = now + WEEK;
    await ctx.db.insert("moneyInvites", { code, spaceId: space._id, createdBy: user._id, expiresAt, isActive: true });
    return { code, expiresAt };
  },
});

export const acceptInvite = mutation({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const code = args.code.trim().toUpperCase();
    const invite = await ctx.db.query("moneyInvites").withIndex("by_code", (q) => q.eq("code", code)).unique();
    if (!invite || !invite.isActive || invite.expiresAt < Date.now()) throw new Error("Invalid or expired invite code");
    const space = await ctx.db.get(invite.spaceId);
    if (!space || space.kind !== "joint") throw new Error("Invalid or expired invite code");

    const members = await memberRows(ctx, space._id);
    // A code only works while the person who made it is still in the space
    if (!members.some((m) => m.userId === invite.createdBy)) throw new Error("Invalid or expired invite code");
    if (members.some((m) => m.userId === user._id)) throw new ConvexError("You are already in this space");
    if (members.length >= MOST_MEMBERS) throw new ConvexError("This space is full");
    if ((await spacesOf(ctx, user._id)).filter((s) => s.space.kind === "joint").length >= MOST_JOINT) {
      throw new ConvexError("That is as many joint spaces as can be kept");
    }

    const now = Date.now();
    await ctx.db.insert("moneyMembers", { spaceId: space._id, userId: user._id, takesReceipts: false, joinedAt: now });
    await ctx.db.patch(invite._id, { usedBy: user._id, usedAt: now, isActive: false });
    await ctx.db.insert("notifications", {
      userId: invite.createdBy,
      type: "money_joined",
      title: "Joined your joint money",
      body: `${user.name} joined "${space.name}"`,
      data: { spaceId: space._id, memberId: user._id },
      read: false,
      createdAt: now,
    });
    return { spaceId: space._id };
  },
});

/** Where this person's scanned receipts and shopping lists go. */
export const setReceiptSpace = mutation({
  args: { spaceId: v.id("moneySpaces"), on: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    await mustBeIn(ctx, user._id, args.spaceId);
    for (const { space, member } of await spacesOf(ctx, user._id)) {
      const wanted = space._id === args.spaceId && args.on !== false;
      if (member.takesReceipts !== wanted) await ctx.db.patch(member._id, { takesReceipts: wanted });
    }
  },
});

/** The space carries on for the others; the last one out closes it. */
export const leave = mutation({
  args: { spaceId: v.id("moneySpaces") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const { space, member } = await mustBeIn(ctx, user._id, args.spaceId);
    if (space.kind === "personal") throw new Error("Your own pockets cannot be left");
    await departSpace(ctx, member);
  },
});

/** The person who started the space can take someone out of it. */
export const removeMember = mutation({
  args: { spaceId: v.id("moneySpaces"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    const { space } = await mustBeIn(ctx, user._id, args.spaceId);
    if (space.createdBy !== user._id) throw new Error("Only the person who started this space can remove someone");
    if (args.userId === user._id) throw new Error("Use leave to go yourself");
    const member = (await memberRows(ctx, space._id)).find((m) => m.userId === args.userId);
    if (!member) throw new Error("They are not in this space");
    await departSpace(ctx, member);
  },
});
