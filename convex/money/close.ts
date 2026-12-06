/** Ending a period: what was kept under cap goes to savings. */

import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, mutation, MutationCtx } from "../_generated/server";
import { closeSums, pocketStates, PocketState } from "../lib/money/budget";
import { spendsOf } from "../lib/money/ledger";
import { addDays, ukDay } from "../lib/money/period";
import {
  balanceOf, carriedInto, closesOf, entriesBetween, movesFor, oldestOpen, plansFor, pocketsOf, requireMoney,
  savingsOf, Window,
} from "./helpers";

/** Statements run late: a period stays open this long after it ends. */
export const GRACE_DAYS = 3;
const MOST_AT_ONCE = 24;

async function freeCash(ctx: MutationCtx, profile: Doc<"moneyProfiles">, end: string, alreadySaved: number) {
  const balance = await balanceOf(ctx, profile, end);
  return balance === undefined ? undefined : balance - alreadySaved;
}

function record(states: PocketState[], free: number | undefined) {
  const sums = closeSums(states, free);
  return {
    lines: sums.lines.map((line, i) => ({ ...line, leftover: states[i].leftover, uncapped: states[i].uncapped })),
    sweptPence: sums.sweptPence,
    withheldPence: sums.withheldPence,
    closedAt: Date.now(),
  };
}

async function closeWindow(ctx: MutationCtx, profile: Doc<"moneyProfiles">, window: Window, closes: Doc<"periodCloses">[]) {
  const { userId } = profile;
  const entries = await entriesBetween(ctx, userId, window.from, window.period.end);
  const plans = plansFor(await pocketsOf(ctx, userId), window, entries);
  const states = pocketStates(
    plans, spendsOf(entries), { start: window.from, end: window.period.end },
    await movesFor(ctx, userId, window.period.start), carriedInto(closes, window)
  );
  const free = await freeCash(ctx, profile, window.period.end, await savingsOf(ctx, userId, closes));
  await ctx.db.insert("periodCloses", { userId, start: window.from, end: window.period.end, ...record(states, free) });
}

/** Closes every period that ended more than the grace days ago. */
export async function closeDuePeriods(ctx: MutationCtx, profile: Doc<"moneyProfiles">, today = ukDay()) {
  let closed = 0;
  for (; closed < MOST_AT_ONCE; closed++) {
    const closes = await closesOf(ctx, profile.userId);
    const window = oldestOpen(profile, closes);
    if (addDays(window.period.end, GRACE_DAYS) >= today) break;
    await closeWindow(ctx, profile, window, closes);
  }
  return closed;
}

/**
 * A late receipt or a re-sorted spend changes a closed period. Its sums are
 * worked again with the limits it was closed under.
 */
export async function recloseDay(ctx: MutationCtx, userId: Id<"users">, day: string) {
  await recloseDays(ctx, userId, [day]);
}

/** Each closed period touched is worked again once, however many days changed in it. */
export async function recloseDays(ctx: MutationCtx, userId: Id<"users">, days: Iterable<string>) {
  const closes = await closesOf(ctx, userId);
  const touched = new Map<string, Doc<"periodCloses">>();
  for (const day of days) {
    const close = closes.find((c) => day >= c.start && day <= c.end);
    if (close) touched.set(close._id, close);
  }
  for (const close of touched.values()) await recloseOne(ctx, userId, close, closes);
}

async function recloseOne(ctx: MutationCtx, userId: Id<"users">, close: Doc<"periodCloses">, closes: Doc<"periodCloses">[]) {
  const profile = await ctx.db.query("moneyProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
  if (!profile) return;
  const entries = await entriesBetween(ctx, userId, close.start, close.end);
  const plans = close.lines
    .filter((l) => l.pocketId)
    .map((l) => ({ pocketId: l.pocketId, name: l.name, capPence: l.limitPence, leftover: l.leftover, uncapped: l.uncapped }));
  // A spend sorted into a pocket the period did not close with still counts
  const known = new Set(plans.map((p) => p.pocketId));
  const names = new Map((await pocketsOf(ctx, userId)).map((p) => [p._id as string, p.name]));
  for (const spend of entries) {
    for (const part of spend.parts) {
      if (!part.pocketId || known.has(part.pocketId)) continue;
      known.add(part.pocketId);
      plans.push({ pocketId: part.pocketId, name: names.get(part.pocketId) ?? "Pocket", capPence: 0, leftover: "none", uncapped: false });
    }
  }
  plans.push({ pocketId: "", name: "Not yet sorted", capPence: 0, leftover: "none", uncapped: false });
  const states = pocketStates(plans, spendsOf(entries), { start: close.start, end: close.end })
    .filter((s) => s.pocketId || s.spentPence !== 0);
  const others = closes.filter((c) => c.end < close.start);
  const free = await freeCash(ctx, profile, close.end, await savingsOf(ctx, userId, others));
  await ctx.db.patch(close._id, record(states, free));
}

export const closeDue = mutation({
  args: {},
  handler: async (ctx) => {
    const { profile } = await requireMoney(ctx);
    return { closed: await closeDuePeriods(ctx, profile) };
  },
});

export const closeDueForAll = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("moneyProfiles").paginate({ cursor: args.cursor ?? null, numItems: 20 });
    for (const profile of page.page) {
      // One broken profile must not stop everyone after it
      try {
        await closeDuePeriods(ctx, profile);
      } catch (error) {
        console.error("Could not close periods for a profile:", error);
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.money.close.closeDueForAll, { cursor: page.continueCursor });
  },
});
