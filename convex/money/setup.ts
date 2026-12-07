/** Starting out, and shaping the pockets. */

import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, MutationCtx } from "../_generated/server";
import { requireCurrentUser } from "../lib/auth";
import { POCKET_TEMPLATES } from "../lib/money/categorize";
import { assertAmount, MAX_PENCE } from "../lib/money/pence";
import { clampStartDay, periodOf, ukDay } from "../lib/money/period";
import { leftoverValidator } from "../schema/money";
import { recloseDay } from "./close";
import { standing } from "./overview";
import { balanceOf, closesOf, ownPocket, pocketsOf, profileOf, requireMoney, savingsOf, windowFor } from "./helpers";

const MOST_POCKETS = 40;

const cleanName = (name: string) => {
  const value = name.trim().replace(/\s+/g, " ").slice(0, 30);
  if (!value) throw new Error("Give the pocket a name");
  return value;
};

function assertBalance(pence: number) {
  if (!Number.isInteger(pence) || Math.abs(pence) > MAX_PENCE) throw new Error("Enter a valid amount");
  return pence;
}

export const start = mutation({
  args: {
    cycleStartDay: v.number(),
    /** True to count spending from the start of the present period */
    wholePeriod: v.boolean(),
    balancePence: v.optional(v.number()),
    pockets: v.array(v.object({ templateKey: v.string(), capPence: v.number() })),
  },
  handler: async (ctx, args) => {
    const user = await requireCurrentUser(ctx);
    if (await profileOf(ctx, user._id)) throw new Error("Your pockets are already set up");
    const now = Date.now();
    const today = ukDay(now);
    const cycleStartDay = clampStartDay(args.cycleStartDay);
    const startDay = args.wholePeriod ? periodOf(today, cycleStartDay).start : today;

    await ctx.db.insert("moneyProfiles", {
      userId: user._id,
      cycleStartDay,
      startDay,
      ...(args.balancePence === undefined
        ? {}
        : { balancePence: assertBalance(args.balancePence), balanceDay: today, balanceSetAt: now }),
      createdAt: now,
    });

    const wanted = new Map(args.pockets.map((p) => [p.templateKey, p.capPence]));
    // Everything else is always there, so no spend is without a home
    if (!wanted.has("other")) wanted.set("other", 0);
    const chosen = POCKET_TEMPLATES.filter((t) => wanted.has(t.key));
    const unchosen = POCKET_TEMPLATES.filter((t) => !wanted.has(t.key)).flatMap((t) => t.categories);
    for (const [index, template] of chosen.entries()) {
      // Categories with no pocket of their own go with the groceries
      const categories = template.key === "groceries" ? [...template.categories, ...unchosen] : template.categories;
      await ctx.db.insert("pockets", {
        userId: user._id,
        name: template.name,
        icon: template.icon,
        color: template.color,
        templateKey: template.key,
        categories,
        capPence: assertAmount(wanted.get(template.key)!, { allowZero: true }),
        leftover: template.key === "bills" ? "none" : "save",
        sortOrder: index,
        fromDay: startDay,
        createdAt: now,
      });
    }
  },
});

export const savePocket = mutation({
  args: {
    pocketId: v.optional(v.id("pockets")),
    name: v.string(),
    icon: v.string(),
    color: v.string(),
    capPence: v.number(),
    leftover: leftoverValidator,
  },
  handler: async (ctx, { pocketId, ...args }) => {
    const { user, profile } = await requireMoney(ctx);
    const fields = {
      name: cleanName(args.name),
      icon: args.icon.slice(0, 40),
      color: /^#[0-9a-f]{6}$/i.test(args.color) ? args.color : "#9CA3AF",
      capPence: assertAmount(args.capPence, { allowZero: true }),
      leftover: args.leftover,
    };
    const pockets = await pocketsOf(ctx, user._id);
    const clash = pockets.find((p) => !p.archivedDay && p._id !== pocketId && p.name.toLowerCase() === fields.name.toLowerCase());
    if (clash) throw new Error("You already have a pocket with that name");
    if (pocketId) {
      await ownPocket(ctx, user._id, pocketId);
      await ctx.db.patch(pocketId, fields);
      return pocketId;
    }
    if (pockets.filter((p) => !p.archivedDay).length >= MOST_POCKETS) throw new Error("That is as many pockets as can be kept");
    const today = ukDay();
    return await ctx.db.insert("pockets", {
      userId: user._id,
      ...fields,
      categories: [],
      sortOrder: pockets.length ? pockets[pockets.length - 1].sortOrder + 1 : 0,
      fromDay: today > profile.startDay ? today : profile.startDay,
      createdAt: Date.now(),
    });
  },
});

export const archivePocket = mutation({
  args: { pocketId: v.id("pockets") },
  handler: async (ctx, args) => {
    const { user } = await requireMoney(ctx);
    const pocket = await ownPocket(ctx, user._id, args.pocketId);
    if (pocket.templateKey === "other") throw new Error("Everything else stays, so no spend is without a home");
    await ctx.db.patch(pocket._id, { archivedDay: ukDay(), categories: [] });
    // Its receipt categories move to Groceries, or failing that to Everything else
    const live = (await pocketsOf(ctx, user._id)).filter((p) => !p.archivedDay && p._id !== pocket._id);
    const heir = live.find((p) => p.templateKey === "groceries") ?? live.find((p) => p.templateKey === "other");
    if (heir) await ctx.db.patch(heir._id, { categories: [...new Set([...heir.categories, ...pocket.categories])] });
  },
});

export const updateProfile = mutation({
  args: {
    cycleStartDay: v.optional(v.number()),
    balancePence: v.optional(v.number()),
    goalName: v.optional(v.string()),
    goalPence: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { profile } = await requireMoney(ctx);
    const patch: Partial<Doc<"moneyProfiles">> = {};
    if (args.cycleStartDay !== undefined) patch.cycleStartDay = clampStartDay(args.cycleStartDay);
    if (args.balancePence !== undefined) {
      const now = Date.now();
      Object.assign(patch, { balancePence: assertBalance(args.balancePence), balanceDay: ukDay(now), balanceSetAt: now });
    }
    if (args.goalName !== undefined) patch.goalName = args.goalName.trim().slice(0, 40) || undefined;
    if (args.goalPence !== undefined) patch.goalPence = assertAmount(args.goalPence, { allowZero: true }) || undefined;
    await ctx.db.patch(profile._id, patch);
  },
});

/**
 * Covers one pocket for the present period only, from another pocket or, with
 * no source, from the money in the account that is not already saved.
 */
export const moveCap = mutation({
  args: { fromPocketId: v.optional(v.id("pockets")), toPocketId: v.id("pockets"), pence: v.number() },
  handler: async (ctx, args) => {
    const { user, profile } = await requireMoney(ctx);
    if (args.fromPocketId === args.toPocketId) throw new Error("Choose two different pockets");
    if (args.fromPocketId) await ownPocket(ctx, user._id, args.fromPocketId);
    await ownPocket(ctx, user._id, args.toPocketId);
    const today = ukDay();
    const closes = await closesOf(ctx, user._id);
    const { period } = windowFor(profile, closes, today);
    const pence = assertAmount(args.pence);
    const { cards } = await standing(ctx, profile, today);
    if (args.fromPocketId) {
      // Only what is really left can be moved, so no money is created
      const source = cards.find((c) => c.pocketId === args.fromPocketId);
      if (!source || source.uncapped || source.archived || pence > source.leftPence) throw new Error("That pocket does not have that much left");
    } else {
      // From the account: only what is free after savings and what other pockets still hold
      const balance = await balanceOf(ctx, profile);
      // Without a balance there is nothing to check the money against, so none can be created
      if (balance === undefined) throw new Error("Add what you have in your account first, in Money settings");
      const free = balance - (await savingsOf(ctx, user._id, closes));
      const held = cards.filter((c) => !c.uncapped && !c.archived).reduce((sum, c) => sum + Math.max(0, c.leftPence), 0);
      if (pence > free - held) throw new Error("Your account does not have that much free after your pockets");
    }
    await ctx.db.insert("pocketMoves", {
      userId: user._id,
      periodStart: period.start,
      fromPocketId: args.fromPocketId,
      toPocketId: args.toPocketId,
      pence,
      createdAt: Date.now(),
    });
    await recloseDay(ctx, user._id, today);
  },
});

/** Takes money out of savings, or puts some in by hand. */
export const moveSavings = mutation({
  args: { pence: v.number(), note: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args) => {
    const { user } = await requireMoney(ctx);
    assertAmount(Math.abs(args.pence));
    if ((await savingsOf(ctx, user._id)) + args.pence < 0) throw new Error("There is not that much in savings");
    const now = Date.now();
    await ctx.db.insert("savingsMoves", {
      userId: user._id,
      day: ukDay(now),
      pence: args.pence,
      note: args.note?.trim().slice(0, 80) || undefined,
      createdAt: now,
    });
  },
});
