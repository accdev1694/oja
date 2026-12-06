/** Spending pockets: a ledger of money in and out, shared out into capped pockets. */

import { defineTable } from "convex/server";
import { v } from "convex/values";

export const leftoverValidator = v.union(v.literal("save"), v.literal("roll"), v.literal("none"));
export const directionValidator = v.union(v.literal("in"), v.literal("out"));
export const partValidator = v.object({ pocketId: v.optional(v.id("pockets")), pence: v.number() });

export const moneyTables = {
  moneyProfiles: defineTable({
    userId: v.id("users"),
    /** Day of the month a budget period begins: usually payday */
    cycleStartDay: v.number(),
    /** First day whose spending counts */
    startDay: v.string(),
    /** What the user said they had, and when. Absent until they say */
    balancePence: v.optional(v.number()),
    balanceDay: v.optional(v.string()),
    balanceSetAt: v.optional(v.number()),
    goalName: v.optional(v.string()),
    goalPence: v.optional(v.number()),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  /** What the user tells the planner about their household. Removed with the account. */
  moneyHouseholds: defineTable({
    userId: v.id("users"),
    adults: v.number(),
    children: v.number(),
    housingKind: v.union(v.literal("mortgage"), v.literal("rent"), v.literal("none")),
    housingPence: v.number(),
    takeHomePence: v.number(),
    bills: v.array(v.object({ name: v.string(), pence: v.number() })),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  pockets: defineTable({
    userId: v.id("users"),
    name: v.string(),
    icon: v.string(),
    color: v.string(),
    templateKey: v.optional(v.string()),
    /** Receipt item categories routed here */
    categories: v.array(v.string()),
    /** Zero means tracked only, with no cap */
    capPence: v.number(),
    leftover: leftoverValidator,
    sortOrder: v.number(),
    /** The cap is shared over the days from this one, in its first period */
    fromDay: v.string(),
    archivedDay: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  moneyEntries: defineTable({
    userId: v.id("users"),
    day: v.string(),
    direction: directionValidator,
    pence: v.number(),
    merchant: v.string(),
    note: v.optional(v.string()),
    /** Which pockets paid. Money in with a pocket is a refund to it */
    parts: v.array(partValidator),
    /** Moved between the user's own accounts: neither income nor spending */
    transfer: v.optional(v.boolean()),
    source: v.union(v.literal("manual"), v.literal("receipt"), v.literal("import"), v.literal("bank")),
    /** The bank's or statement's identity for this line */
    externalId: v.optional(v.string()),
    receiptId: v.optional(v.id("receipts")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_day", ["userId", "day"])
    .index("by_user_external", ["userId", "externalId"])
    .index("by_receipt", ["receiptId"])
    .index("by_user", ["userId"]),

  /** What the user taught: this payee belongs to that pocket */
  payeeRules: defineTable({
    userId: v.id("users"),
    merchantKey: v.string(),
    pocketId: v.id("pockets"),
  })
    .index("by_user_key", ["userId", "merchantKey"])
    .index("by_user", ["userId"]),

  /** Cap moved from one pocket to another for one period */
  pocketMoves: defineTable({
    userId: v.id("users"),
    periodStart: v.string(),
    fromPocketId: v.optional(v.id("pockets")),
    toPocketId: v.optional(v.id("pockets")),
    pence: v.number(),
    createdAt: v.number(),
  })
    .index("by_user_period", ["userId", "periodStart"])
    .index("by_user", ["userId"]),

  periodCloses: defineTable({
    userId: v.id("users"),
    start: v.string(),
    end: v.string(),
    lines: v.array(
      v.object({
        pocketId: v.string(),
        name: v.string(),
        limitPence: v.number(),
        spentPence: v.number(),
        savedPence: v.number(),
        rolledPence: v.number(),
        leftover: leftoverValidator,
        uncapped: v.optional(v.boolean()),
      })
    ),
    sweptPence: v.number(),
    withheldPence: v.number(),
    closedAt: v.number(),
  })
    .index("by_user_start", ["userId", "start"])
    .index("by_user", ["userId"]),

  /** Savings added or taken out by hand */
  savingsMoves: defineTable({
    userId: v.id("users"),
    day: v.string(),
    pence: v.number(),
    note: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),
};
