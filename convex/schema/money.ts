/** Spending pockets: a ledger of money in and out, shared out into capped pockets. */

import { defineTable } from "convex/server";
import { v } from "convex/values";

export const leftoverValidator = v.union(v.literal("save"), v.literal("roll"), v.literal("none"));
export const directionValidator = v.union(v.literal("in"), v.literal("out"));
export const partValidator = v.object({ pocketId: v.optional(v.id("pockets")), pence: v.number() });

export const moneyTables = {
  /** Whose money a ledger is: one person's own, or a joint "Home" shared by members */
  moneySpaces: defineTable({
    kind: v.union(v.literal("personal"), v.literal("joint")),
    name: v.string(),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_creator", ["createdBy"]),

  moneyMembers: defineTable({
    spaceId: v.id("moneySpaces"),
    userId: v.id("users"),
    /** Scanned receipts and shopping lists feed this space. One per person */
    takesReceipts: v.boolean(),
    joinedAt: v.number(),
  })
    .index("by_space", ["spaceId"])
    .index("by_user", ["userId"])
    .index("by_space_user", ["spaceId", "userId"]),

  /** One use, a week long, like the list invites */
  moneyInvites: defineTable({
    code: v.string(),
    spaceId: v.id("moneySpaces"),
    createdBy: v.id("users"),
    expiresAt: v.number(),
    usedBy: v.optional(v.id("users")),
    usedAt: v.optional(v.number()),
    isActive: v.boolean(),
  })
    .index("by_code", ["code"])
    .index("by_space", ["spaceId"]),

  moneyProfiles: defineTable({
    spaceId: v.id("moneySpaces"),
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
  }).index("by_space", ["spaceId"]),

  /** What the user tells the planner about their household. Removed with the account. */
  moneyHouseholds: defineTable({
    spaceId: v.id("moneySpaces"),
    adults: v.number(),
    children: v.number(),
    housingKind: v.union(v.literal("mortgage"), v.literal("rent"), v.literal("none")),
    housingPence: v.number(),
    takeHomePence: v.number(),
    bills: v.array(v.object({ name: v.string(), pence: v.number() })),
    updatedAt: v.number(),
  }).index("by_space", ["spaceId"]),

  pockets: defineTable({
    spaceId: v.id("moneySpaces"),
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
  }).index("by_space", ["spaceId"]),

  moneyEntries: defineTable({
    spaceId: v.id("moneySpaces"),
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
    /** The shopping list this paid for, so its receipt is not counted again */
    listId: v.optional(v.id("shoppingLists")),
    /** What was typed for that shop. The figure is this, or its receipts' total if that is more */
    typedPence: v.optional(v.number()),
    /** Every receipt this shop's figure has counted, so a recount never loses or doubles one */
    receiptIds: v.optional(v.array(v.id("receipts"))),
    /** Who added it. Absent for bank lines, or when that person has gone */
    addedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_space_day", ["spaceId", "day"])
    .index("by_space_external", ["spaceId", "externalId"])
    .index("by_receipt", ["receiptId"])
    .index("by_list", ["listId"])
    .index("by_space", ["spaceId"]),

  /** What the user taught: this payee belongs to that pocket */
  payeeRules: defineTable({
    spaceId: v.id("moneySpaces"),
    merchantKey: v.string(),
    pocketId: v.id("pockets"),
  })
    .index("by_space_key", ["spaceId", "merchantKey"])
    .index("by_space", ["spaceId"]),

  /** Cap moved from one pocket to another for one period */
  pocketMoves: defineTable({
    spaceId: v.id("moneySpaces"),
    periodStart: v.string(),
    fromPocketId: v.optional(v.id("pockets")),
    toPocketId: v.optional(v.id("pockets")),
    pence: v.number(),
    createdAt: v.number(),
  })
    .index("by_space_period", ["spaceId", "periodStart"])
    .index("by_space", ["spaceId"]),

  periodCloses: defineTable({
    spaceId: v.id("moneySpaces"),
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
    .index("by_space_start", ["spaceId", "start"])
    .index("by_space", ["spaceId"]),

  /** Savings added or taken out by hand */
  savingsMoves: defineTable({
    spaceId: v.id("moneySpaces"),
    day: v.string(),
    pence: v.number(),
    note: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_space", ["spaceId"]),
};
