/** What the screens show. The app says which day it is, so results stay cacheable. */

import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { query, QueryCtx } from "../_generated/server";
import { pace, pocketStates } from "../lib/money/budget";
import { balanceAt, spendsOf } from "../lib/money/ledger";
import { weekly } from "../lib/money/weekly";
import { isDay, ukDay } from "../lib/money/period";
import { carriedInto, closesOf, entriesBetween, movesFor, optionalMoney, plansFor, pocketsOf, savingsOf, windowFor } from "./helpers";

const dayArg = (today: string) => (isDay(today) ? today : ukDay());

/** The present period as it stands. */
export async function standing(ctx: QueryCtx, profile: Doc<"moneyProfiles">, today: string) {
  const { userId } = profile;
  const closes = await closesOf(ctx, userId);
  const window = windowFor(profile, closes, today);
  const entries = await entriesBetween(ctx, userId, window.from, window.period.end);
  const pockets = await pocketsOf(ctx, userId);
  const range = { start: window.from, end: window.period.end };
  const states = pocketStates(
    plansFor(pockets, window, entries), spendsOf(entries), range,
    await movesFor(ctx, userId, window.period.start), carriedInto(closes, window)
  );
  const byId = new Map<string, Doc<"pockets">>(pockets.map((p) => [p._id, p]));
  const spends = spendsOf(entries);
  const cards = states
    .filter((s) => s.pocketId)
    .map((s) => {
      const pocket = byId.get(s.pocketId)!;
      return {
        ...s,
        pocketId: pocket._id,
        icon: pocket.icon,
        color: pocket.color,
        templateKey: pocket.templateKey,
        baseCapPence: pocket.capPence,
        archived: !!pocket.archivedDay,
        ...pace(s, window.period, today, window.from),
        week: s.uncapped ? undefined : weekly(spends, s.pocketId, s.limitPence, window.period, today, window.from),
      };
    });
  return { window, closes, entries, pockets, states, cards };
}

export const overview = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const money = await optionalMoney(ctx);
    if (!money) return { ready: false as const };
    const { profile, user } = money;
    const today = dayArg(args.today);
    const { window, closes, entries, states, cards } = await standing(ctx, profile, today);

    const savingsPence = await savingsOf(ctx, user._id, closes);
    const since = profile.balanceDay ? await entriesBetween(ctx, user._id, profile.balanceDay) : [];
    const balancePence = balanceAt(profile, since);
    const freePence = balancePence === undefined ? undefined : balancePence - savingsPence;

    const live = entries.filter((e) => !e.transfer);
    const incomePence = live.filter((e) => e.direction === "in" && !e.parts.some((p) => p.pocketId)).reduce((sum, e) => sum + e.pence, 0);
    const spentPence = states.reduce((sum, s) => sum + s.spentPence, 0);

    // Bills are spoken for, so they are not part of what is free to spend today
    const flexible = cards.filter((c) => !c.uncapped && c.templateKey !== "bills" && !c.archived);
    const left = flexible.reduce((sum, c) => sum + c.leftPence, 0);
    const daysLeft = cards[0]?.daysLeft ?? 0;
    const spendable = Math.max(0, freePence === undefined ? left : Math.min(left, freePence));
    const safeTodayPence = flexible.length && daysLeft ? Math.floor(spendable / daysLeft) : undefined;

    const last = closes.length ? closes.reduce((a, b) => (a.end > b.end ? a : b)) : undefined;
    return {
      ready: true as const,
      period: window.period,
      from: window.from,
      daysLeft,
      cycleStartDay: profile.cycleStartDay,
      balancePence,
      freePence,
      savingsPence,
      goal: profile.goalPence ? { name: profile.goalName ?? "Savings goal", pence: profile.goalPence } : undefined,
      incomePence,
      spentPence,
      capPence: cards.filter((c) => !c.uncapped).reduce((sum, c) => sum + c.limitPence, 0),
      safeTodayPence,
      pockets: cards.filter((c) => !c.archived || c.spentPence !== 0),
      unsorted: live.filter((e) => e.direction === "out" && e.parts.some((p) => !p.pocketId)).length,
      lastClose: last ? { start: last.start, end: last.end, sweptPence: last.sweptPence, withheldPence: last.withheldPence } : undefined,
    };
  },
});

const MOST_ROWS = 200;

export const activity = query({
  args: { today: v.string(), pocketId: v.optional(v.id("pockets")), unsortedOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const money = await optionalMoney(ctx);
    if (!money) return [];
    const newest = await ctx.db
      .query("moneyEntries")
      .withIndex("by_user_day", (q) => q.eq("userId", money.user._id))
      .order("desc")
      .take(args.pocketId || args.unsortedOnly ? 1000 : MOST_ROWS);
    return newest
      .filter((e) => !args.pocketId || e.parts.some((p) => p.pocketId === args.pocketId))
      .filter((e) => !args.unsortedOnly || (e.direction === "out" && !e.transfer && e.parts.some((p) => !p.pocketId)))
      .slice(0, MOST_ROWS);
  },
});

export const pocket = query({
  args: { today: v.string(), pocketId: v.id("pockets") },
  handler: async (ctx, args) => {
    const money = await optionalMoney(ctx);
    if (!money) return null;
    const found = await ctx.db.get(args.pocketId);
    if (!found || found.userId !== money.user._id) return null;
    const { window, entries, cards } = await standing(ctx, money.profile, dayArg(args.today));
    const card = cards.find((c) => c.pocketId === found._id);
    if (!card) return null;
    const payees = new Map<string, number>();
    for (const spend of entries) {
      if (spend.transfer || spend.direction !== "out") continue;
      const pence = spend.parts.filter((p) => p.pocketId === found._id).reduce((sum, p) => sum + p.pence, 0);
      if (pence) payees.set(spend.merchant, (payees.get(spend.merchant) ?? 0) + pence);
    }
    return {
      period: window.period,
      card,
      payees: [...payees].map(([name, pence]) => ({ name, pence })).sort((a, b) => b.pence - a.pence).slice(0, 5),
    };
  },
});

export const savings = query({
  args: {},
  handler: async (ctx) => {
    const money = await optionalMoney(ctx);
    if (!money) return null;
    const { user, profile } = money;
    const closes = await closesOf(ctx, user._id);
    const moves = await ctx.db.query("savingsMoves").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    const events = [
      ...closes.map((c) => ({ day: c.end, pence: c.sweptPence, withheldPence: c.withheldPence, label: "Kept under your caps", lines: c.lines.filter((l) => l.savedPence > 0).map((l) => ({ name: l.name, pence: l.savedPence })) })),
      ...moves.map((m) => ({ day: m.day, pence: m.pence, withheldPence: 0, label: m.note ?? (m.pence < 0 ? "Taken out" : "Added by hand"), lines: [] })),
    ].sort((a, b) => b.day.localeCompare(a.day));
    return {
      totalPence: events.reduce((sum, e) => sum + e.pence, 0),
      goal: profile.goalPence ? { name: profile.goalName ?? "Savings goal", pence: profile.goalPence } : undefined,
      events,
    };
  },
});
