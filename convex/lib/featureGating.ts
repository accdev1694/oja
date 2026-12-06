/**
 * Feature gating helpers for subscription enforcement.
 * Used by mutations to check if a user can perform premium actions.
 */

import { GenericQueryCtx } from "convex/server";
import { DataModel, Id } from "../_generated/dataModel";

// AI feature limits by plan (monthly)
export const AI_LIMITS = {
  voice: {
    free: 10,
    premium_monthly: 200,
    premium_annual: 200,
  },
  // Receipts: free users get unlimited for tracking, but point-earning scans are limited to 1/mo
  receipt_scan: {
    free: -1, // Unlimited receipt scanning for tracking
    premium_monthly: -1,
    premium_annual: -1,
  },
  price_estimate: {
    free: 30,
    premium_monthly: 200,
    premium_annual: 200,
  },
  health_analysis: {
    free: 10,
    premium_monthly: 50,
    premium_annual: 50,
  },
  list_suggestions: {
    free: 20,
    premium_monthly: 100,
    premium_annual: 100,
  },
  product_scan: {
    free: 20,
    premium_monthly: 100,
    premium_annual: 100,
  },
  item_variants: {
    free: 15,
    premium_monthly: 60,
    premium_annual: 60,
  },
  pantry_seed: {
    free: 3,
    premium_monthly: 10,
    premium_annual: 10,
  },
  // A plan explanation: rare, and the plan itself needs no AI
  money_plan: {
    free: 5,
    premium_monthly: 20,
    premium_annual: 20,
  },
  tts: {
    free: 50,
    premium_monthly: 300,
    premium_annual: 300,
  },
} as const;

export function getFreeFeatures() {
  return {
    maxLists: 2, // Down from 3
    maxPantryItems: 30, // Down from 50
    maxReceiptScans: AI_LIMITS.receipt_scan.free,
    maxVoiceRequests: AI_LIMITS.voice.free,
    receiptScanning: true,
    priceHistory: true,
    partnerMode: false,
    insights: true,
    exportData: true,
  };
}

export function getPlanFeatures(plan: string) {
  if (plan === "free") return getFreeFeatures();
  const voiceLimit = AI_LIMITS.voice[plan as keyof typeof AI_LIMITS.voice] ?? 200;
  return {
    maxLists: -1,
    maxPantryItems: -1,
    maxReceiptScans: -1, // unlimited for paid
    maxVoiceRequests: voiceLimit,
    receiptScanning: true,
    priceHistory: true,
    partnerMode: true,
    insights: true,
    exportData: true,
  };
}

/** Read-time guard: treat expired trials as expired even if the cron hasn't run yet. */
export function isTrialExpired(sub: { status: string; trialEndsAt?: number } | null): boolean {
  if (!sub) return false;
  return sub.status === "trial" && sub.trialEndsAt != null && sub.trialEndsAt <= Date.now();
}

export function effectiveStatus(sub: { status: string; trialEndsAt?: number } | null): string {
  if (!sub) return "free";
  if (isTrialExpired(sub)) return "expired";
  return sub.status;
}

export function isEffectivelyPremium(sub: { status: string; trialEndsAt?: number } | null): boolean {
  const status = effectiveStatus(sub);
  return status === "active" || status === "trial";
}

// ============================================================================
// TIER SYSTEM — Scan-based tiers with points rates
// ============================================================================

export type TierName = "bronze" | "silver" | "gold" | "platinum";

export interface TierConfig {
  tier: TierName;
  pointsPerScan: number;
  maxEarningScans: number; // monthly cap for earning points
  maxPoints: number;       // monthly max points
  threshold: number;       // lifetime scans to reach
}

// These are the rates for PREMIUM users. Free users are capped separately (1 scan, 100pts)
export const TIER_TABLE: TierConfig[] = [
  { tier: "bronze",   threshold: 0,   pointsPerScan: 150, maxEarningScans: 4, maxPoints: 600 },
  { tier: "silver",   threshold: 20,  pointsPerScan: 175, maxEarningScans: 5, maxPoints: 875 },
  { tier: "gold",     threshold: 50,  pointsPerScan: 200, maxEarningScans: 6, maxPoints: 1200 },
  { tier: "platinum", threshold: 100, pointsPerScan: 225, maxEarningScans: 6, maxPoints: 1350 },
];

export function getTierFromScans(lifetimeScans: number): TierConfig {
  // Defensively sort ascending by threshold to guarantee correct lookup
  const sorted = [...TIER_TABLE].sort((a, b) => a.threshold - b.threshold);
  let result = sorted[0];
  for (const t of sorted) {
    if (lifetimeScans >= t.threshold) result = t;
  }
  return result;
}

export function getNextTierInfo(lifetimeScans: number) {
  const current = getTierFromScans(lifetimeScans);
  const currentIdx = TIER_TABLE.findIndex((t) => t.tier === current.tier);
  if (currentIdx >= TIER_TABLE.length - 1) {
    return { nextTier: null, scansToNextTier: 0 };
  }
  const next = TIER_TABLE[currentIdx + 1];
  return {
    nextTier: next.tier,
    scansToNextTier: Math.max(0, next.threshold - lifetimeScans),
  };
}

export function getMaxEarningScans(tier: TierConfig, isPremium: boolean): number {
  if (!isPremium) return 1;
  return tier.maxEarningScans;
}

export function getPointsPerScan(tier: TierConfig, isPremium: boolean): number {
  if (!isPremium) return 100;
  return tier.pointsPerScan;
}

/**
 * Check feature access for a user.
 * Returns plan features and whether the user has premium.
 */
export async function checkFeatureAccess(ctx: GenericQueryCtx<DataModel>, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  const sub = await ctx.db
    .query("subscriptions")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .first();

  const isPremium = (sub ? isEffectivelyPremium(sub) : false) || !!user?.isAdmin;

  const plan = user?.isAdmin ? "premium_annual" : (sub?.plan ?? "free");
  const features = isPremium ? getPlanFeatures(plan) : getFreeFeatures();

  return { isPremium, plan, features };
}

/**
 * Check if user can create a new shopping list.
 * Free tier: max 2 active lists.
 */
export async function canCreateList(ctx: GenericQueryCtx<DataModel>, userId: Id<"users">): Promise<{ allowed: boolean; reason?: string; currentCount?: number; maxCount?: number }> {
  const { isPremium, features } = await checkFeatureAccess(ctx, userId);
  if (isPremium || features.maxLists === -1) {
    return { allowed: true };
  }

  const activeLists = await ctx.db
    .query("shoppingLists")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "active"))
    .take(features.maxLists + 1);

  const activeCount = activeLists.length;

  if (activeCount >= features.maxLists) {
    return {
      allowed: false,
      reason: `Free plan allows ${features.maxLists} active lists. Upgrade to Premium for unlimited lists.`,
      currentCount: activeCount,
      maxCount: features.maxLists,
    };
  }

  return { allowed: true, currentCount: activeCount, maxCount: features.maxLists };
}

/**
 * Check if user can add a new pantry item.
 * Free tier: max 30 items.
 */
export async function canAddPantryItem(ctx: GenericQueryCtx<DataModel>, userId: Id<"users">): Promise<{ allowed: boolean; reason?: string; currentCount?: number; maxCount?: number }> {
  const { isPremium, features } = await checkFeatureAccess(ctx, userId);
  if (isPremium || features.maxPantryItems === -1) {
    return { allowed: true };
  }

  const items = await ctx.db
    .query("pantryItems")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "active"))
    .take(features.maxPantryItems + 1);

  if (items.length >= features.maxPantryItems) {
    return {
      allowed: false,
      reason: `Free plan allows ${features.maxPantryItems} pantry items. Upgrade to Premium for unlimited items.`,
      currentCount: items.length,
      maxCount: features.maxPantryItems,
    };
  }

  return { allowed: true, currentCount: items.length, maxCount: features.maxPantryItems };
}

/**
 * Check if user has premium access for a specific feature.
 */
export async function requireFeature(ctx: GenericQueryCtx<DataModel>, userId: Id<"users">, feature: string): Promise<{ allowed: boolean; reason?: string }> {
  const { features } = await checkFeatureAccess(ctx, userId);
  const hasAccess = features[feature as keyof typeof features];

  if (!hasAccess) {
    return {
      allowed: false,
      reason: `${feature} requires a Premium subscription. Upgrade to unlock this feature.`,
    };
  }

  return { allowed: true };
}

/**
 * Get AI feature limit for a user's plan.
 */
export function getAILimit(plan: string, feature: keyof typeof AI_LIMITS): number {
  const limits = AI_LIMITS[feature];
  const planKey = plan as keyof typeof limits;
  return limits[planKey] ?? limits.free;
}

export function getStartOfMonth(timestamp: number) {
  const d = new Date(timestamp);
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}
