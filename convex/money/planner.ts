/** The household planner: facts in, suggested pockets and caps out. */

import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, QueryCtx } from "../_generated/server";
import { POCKET_TEMPLATES } from "../lib/money/categorize";
import { MAX_PENCE } from "../lib/money/pence";
import { ukDay } from "../lib/money/period";
import { describePlan, Household, planHousehold, shareIncome } from "../lib/money/planner";
import { optionalMoney, pocketsOf, requireMoney, spaceArg } from "./helpers";

const MOST_BILLS = 20;
const MOST_POCKETS = 40;

const householdArgs = {
  adults: v.number(),
  children: v.number(),
  housingKind: v.union(v.literal("mortgage"), v.literal("rent"), v.literal("none")),
  housingPence: v.number(),
  takeHomePence: v.number(),
  bills: v.array(v.object({ name: v.string(), pence: v.number() })),
};

const money = (pence: number, allowZero: boolean) => {
  if (!Number.isInteger(pence) || pence < (allowZero ? 0 : 1) || pence > MAX_PENCE) throw new Error("Enter a valid amount");
  return pence;
};

const count = (value: number, least: number, most: number) => {
  if (!Number.isInteger(value) || value < least || value > most) throw new Error("Enter a valid number of people");
  return value;
};

const asHousehold = (row: Doc<"moneyHouseholds">): Household => ({
  adults: row.adults, children: row.children, housingKind: row.housingKind, housingPence: row.housingPence,
  takeHomePence: row.takeHomePence, bills: row.bills,
});

export async function savedHousehold(ctx: QueryCtx, spaceId?: Id<"moneySpaces">) {
  const money = await optionalMoney(ctx, spaceId);
  if (!money) return null;
  return await ctx.db.query("moneyHouseholds").withIndex("by_space", (q) => q.eq("spaceId", money.space._id)).unique();
}

export const household = query({
  args: { spaceId: spaceArg },
  handler: async (ctx, args) => {
    const row = await savedHousehold(ctx, args.spaceId);
    return row ? asHousehold(row) : null;
  },
});

export const saveHousehold = mutation({
  args: { ...householdArgs, spaceId: spaceArg },
  handler: async (ctx, args) => {
    const { space } = await requireMoney(ctx, args.spaceId);
    if (args.bills.length > MOST_BILLS) throw new Error("That is more bills than can be kept");
    const fields = {
      adults: count(args.adults, 1, 6),
      children: count(args.children, 0, 12),
      housingKind: args.housingKind,
      housingPence: args.housingKind === "none" ? 0 : money(args.housingPence, true),
      takeHomePence: money(args.takeHomePence, false),
      bills: args.bills
        .map((b) => ({ name: b.name.trim().replace(/\s+/g, " ").slice(0, 40), pence: money(b.pence, true) }))
        .filter((b) => b.name && b.pence > 0),
      updatedAt: Date.now(),
    };
    const existing = await ctx.db.query("moneyHouseholds").withIndex("by_space", (q) => q.eq("spaceId", space._id)).unique();
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("moneyHouseholds", { spaceId: space._id, ...fields });
  },
});

/** The plan for the saved household, with a short summary and how an example payment would be shared. */
export const plan = query({
  args: { spaceId: spaceArg, incomePence: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const row = await savedHousehold(ctx, args.spaceId);
    if (!row) return null;
    const made = planHousehold(asHousehold(row));
    const income = args.incomePence && args.incomePence > 0 && args.incomePence <= MAX_PENCE ? args.incomePence : row.takeHomePence;
    return { household: asHousehold(row), plan: made, summary: describePlan(made), income: shareIncome(income, made), incomePence: income };
  },
});

/** Sets the caps of the space's pockets to the plan's, creating any that are missing. */
export const applyPlan = mutation({
  args: { spaceId: spaceArg },
  handler: async (ctx, args) => {
    const { space, profile } = await requireMoney(ctx, args.spaceId);
    const row = await ctx.db.query("moneyHouseholds").withIndex("by_space", (q) => q.eq("spaceId", space._id)).unique();
    if (!row) throw new Error("Tell the planner about your household first");
    const made = planHousehold(asHousehold(row));
    const pockets = await pocketsOf(ctx, space._id);
    const now = Date.now();
    let changed = 0;
    for (const wanted of made.pockets) {
      const live = pockets.find((p) => !p.archivedDay && (p.templateKey === wanted.templateKey || p.name.toLowerCase() === wanted.name.toLowerCase()));
      if (live) {
        if (live.capPence !== wanted.capPence) {
          await ctx.db.patch(live._id, { capPence: wanted.capPence });
          changed++;
        }
        continue;
      }
      const template = POCKET_TEMPLATES.find((t) => t.key === wanted.templateKey);
      if (!template) continue;
      if (pockets.filter((p) => !p.archivedDay).length >= MOST_POCKETS) throw new Error("That is as many pockets as can be kept");
      // A category belongs to one pocket only, so it leaves whoever held it
      for (const other of pockets) {
        if (other.archivedDay || !other.categories.some((c) => template.categories.includes(c))) continue;
        await ctx.db.patch(other._id, { categories: other.categories.filter((c) => !template.categories.includes(c)) });
        other.categories = other.categories.filter((c) => !template.categories.includes(c));
      }
      const today = ukDay(now);
      const row = {
        spaceId: space._id, name: template.name, icon: template.icon, color: template.color, templateKey: template.key,
        categories: template.categories, capPence: wanted.capPence, leftover: template.key === "bills" ? ("none" as const) : ("save" as const),
        sortOrder: pockets.length ? pockets[pockets.length - 1].sortOrder + 1 : 0,
        fromDay: today > profile.startDay ? today : profile.startDay, createdAt: now,
      };
      const _id = await ctx.db.insert("pockets", row);
      const created = await ctx.db.get(_id);
      if (created) pockets.push(created);
      changed++;
    }
    return { changed };
  },
});
