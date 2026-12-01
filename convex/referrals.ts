import { mutation, query } from "./_generated/server";
import { v , ConvexError } from "convex/values";

import { internal } from "./_generated/api";
import { requireCurrentUser } from "./lib/auth";

// Referral codes may only be applied by accounts created within this window
const REFERRAL_ELIGIBILITY_MS = 7 * 24 * 60 * 60 * 1000;

function generateSecureCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/**
 * Generate a unique referral code for a user
 */
export const generateReferralCode = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireCurrentUser(ctx);

    // Check if code already exists
    const existing = await ctx.db
      .query("referralCodes")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();

    if (existing) return existing.code;

    // Generate unique 8-char code (cryptographically random, unambiguous alphabet)
    let code = "";
    for (let i = 0; i < 5 && !code; i++) {
      const candidate = generateSecureCode();
      const clash = await ctx.db
        .query("referralCodes")
        .withIndex("by_code", (q) => q.eq("code", candidate))
        .first();
      if (!clash) code = candidate;
    }
    if (!code) throw new ConvexError("Could not generate a unique referral code, please retry");

    await ctx.db.insert("referralCodes", {
      userId: user._id,
      code,
      referredUsers: [],
      pointsEarned: 0,
      createdAt: Date.now(),
    });

    return code;
  },
});

/**
 * Apply a referral code during signup/onboarding
 */
export const applyReferralCode = mutation({
  args: {
    code: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) throw new Error("User not found");

    if (Date.now() - user._creationTime > REFERRAL_ELIGIBILITY_MS) {
      throw new ConvexError("Referral codes can only be applied within 7 days of signing up");
    }

    const referral = await ctx.db
      .query("referralCodes")
      .withIndex("by_code", (q) => q.eq("code", args.code.toUpperCase()))
      .first();

    if (!referral) throw new ConvexError("Invalid referral code");
    if (referral.userId === user._id) throw new ConvexError("You cannot refer yourself");

    // Check if user was already referred
    const alreadyReferred = await ctx.db
      .query("pointsTransactions")
      .withIndex("by_user_and_type", (q) => q.eq("userId", user._id).eq("type", "bonus"))
      .filter((q) => q.eq(q.field("source"), "referral_welcome"))
      .first();

    if (alreadyReferred) throw new ConvexError("Referral code already applied");

    // Award 500 points to the new user immediately as a welcome bonus
    await ctx.runMutation(internal.points.awardBonusPoints, {
      userId: user._id,
      amount: 500,
      source: "referral_welcome",
      metadata: { referredBy: referral.userId }
    });

    // Award 500 points to the referrer
    await ctx.runMutation(internal.points.awardBonusPoints, {
      userId: referral.userId,
      amount: 500,
      source: "referral_reward",
      metadata: { referredUser: user._id }
    });

    // Update referral record
    const referredUsers = [...referral.referredUsers, user._id];
    await ctx.db.patch(referral._id, {
      referredUsers,
      pointsEarned: referral.pointsEarned + 500,
    });

    return { success: true, pointsEarned: 500 };
  },
});

/**
 * Get user's referral info
 */
export const getMyReferralInfo = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) return null;

    const referral = await ctx.db
      .query("referralCodes")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();

    return referral;
  },
});
