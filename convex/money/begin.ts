/** Starting a space: its profile and first pockets. A person's own, or a joint one. */

import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { POCKET_TEMPLATES } from "../lib/money/categorize";
import { assertAmount, MAX_PENCE } from "../lib/money/pence";
import { clampStartDay, periodOf, ukDay } from "../lib/money/period";

export const beginArgs = {
  cycleStartDay: v.number(),
  /** True to count spending from the start of the present period */
  wholePeriod: v.boolean(),
  balancePence: v.optional(v.number()),
  pockets: v.array(v.object({ templateKey: v.string(), capPence: v.number() })),
};

export function assertBalance(pence: number) {
  if (!Number.isInteger(pence) || Math.abs(pence) > MAX_PENCE) throw new Error("Enter a valid amount");
  return pence;
}

interface Begin {
  cycleStartDay: number;
  wholePeriod: boolean;
  balancePence?: number;
  pockets: { templateKey: string; capPence: number }[];
}

export async function beginSpace(
  ctx: MutationCtx,
  userId: Id<"users">,
  kind: "personal" | "joint",
  name: string,
  args: Begin
) {
  const now = Date.now();
  const today = ukDay(now);
  const cycleStartDay = clampStartDay(args.cycleStartDay);
  const startDay = args.wholePeriod ? periodOf(today, cycleStartDay).start : today;

  const spaceId = await ctx.db.insert("moneySpaces", { kind, name, createdBy: userId, createdAt: now });
  // A person's own pockets take their receipts, unless they already sent them somewhere else
  const already = (await ctx.db.query("moneyMembers").withIndex("by_user", (q) => q.eq("userId", userId)).collect()).some((m) => m.takesReceipts);
  await ctx.db.insert("moneyMembers", { spaceId, userId, takesReceipts: kind === "personal" && !already, joinedAt: now });
  await ctx.db.insert("moneyProfiles", {
    spaceId,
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
      spaceId,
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
  return spaceId;
}
