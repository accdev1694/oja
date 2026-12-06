/** Shared reading of one user's money tables. */

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getCurrentUser, requireCurrentUser } from "../lib/auth";
import type { Move, PocketPlan } from "../lib/money/budget";
import { prorate, spentByPocket } from "../lib/money/budget";
import type { Part } from "../lib/money/categorize";
import { balanceAt, spendsOf } from "../lib/money/ledger";
import { addDays, Period, periodOf } from "../lib/money/period";

export async function profileOf(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db.query("moneyProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
}

/** For queries: nothing for a signed-out user or one who has not started. */
export async function optionalMoney(ctx: QueryCtx) {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  const profile = await profileOf(ctx, user._id);
  return profile ? { user, profile } : null;
}

export async function requireMoney(ctx: MutationCtx) {
  const user = await requireCurrentUser(ctx);
  const profile = await profileOf(ctx, user._id);
  if (!profile) throw new Error("Set up your pockets first");
  return { user, profile };
}

export async function pocketsOf(ctx: QueryCtx, userId: Id<"users">) {
  const all = await ctx.db.query("pockets").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  return all.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function ownPocket(ctx: QueryCtx, userId: Id<"users">, pocketId: Id<"pockets">) {
  const pocket = await ctx.db.get(pocketId);
  if (!pocket || pocket.userId !== userId) throw new Error("Pocket not found");
  return pocket;
}

export async function entriesBetween(ctx: QueryCtx, userId: Id<"users">, from: string, to?: string) {
  return await ctx.db
    .query("moneyEntries")
    .withIndex("by_user_day", (q) => (to ? q.eq("userId", userId).gte("day", from).lte("day", to) : q.eq("userId", userId).gte("day", from)))
    .collect();
}

export async function closesOf(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db.query("periodCloses").withIndex("by_user_start", (q) => q.eq("userId", userId)).collect();
}

export async function savingsOf(ctx: QueryCtx, userId: Id<"users">, closes?: Doc<"periodCloses">[]) {
  const swept = (closes ?? (await closesOf(ctx, userId))).reduce((sum, c) => sum + c.sweptPence, 0);
  const moves = await ctx.db.query("savingsMoves").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  return swept + moves.reduce((sum, m) => sum + m.pence, 0);
}

export async function balanceOf(ctx: QueryCtx, profile: Doc<"moneyProfiles">, upTo?: string) {
  if (!profile.balanceDay) return undefined;
  if (upTo && upTo < profile.balanceDay && profile.balancePence !== undefined) {
    // The balance was set after this day: take back what moved in between
    const since = await entriesBetween(ctx, profile.userId, addDays(upTo, 1), profile.balanceDay);
    const inside = since.filter((e) => !e.transfer && (e.day < profile.balanceDay! || e.createdAt <= (profile.balanceSetAt ?? 0)));
    return profile.balancePence - inside.reduce((sum, e) => sum + (e.direction === "in" ? e.pence : -e.pence), 0);
  }
  const entries = await entriesBetween(ctx, profile.userId, profile.balanceDay);
  return balanceAt(profile, entries, upTo);
}

export async function movesFor(ctx: QueryCtx, userId: Id<"users">, periodStart: string): Promise<Move[]> {
  return await ctx.db
    .query("pocketMoves")
    .withIndex("by_user_period", (q) => q.eq("userId", userId).eq("periodStart", periodStart))
    .collect();
}

export interface Window {
  /** The whole payday-to-payday period */
  period: Period;
  /** The first day counted in it */
  from: string;
}

/** The period holding `day`, counted from where earlier closed periods stop. */
export function windowFor(profile: Doc<"moneyProfiles">, closes: { end: string }[], day: string): Window {
  const lastEnd = closes.reduce((latest, c) => (c.end > latest && c.end < day ? c.end : latest), "");
  const cursor = lastEnd ? addDays(lastEnd, 1) : profile.startDay;
  const period = periodOf(day < cursor ? cursor : day, profile.cycleStartDay);
  return { period, from: cursor > period.start ? cursor : period.start };
}

/** The earliest period that has not been closed. */
export function oldestOpen(profile: Doc<"moneyProfiles">, closes: { end: string }[]): Window {
  const lastEnd = closes.reduce((latest, c) => (c.end > latest ? c.end : latest), "");
  const cursor = lastEnd ? addDays(lastEnd, 1) : profile.startDay;
  const period = periodOf(cursor, profile.cycleStartDay);
  return { period, from: cursor };
}

/** The pockets that take part in a window, their caps shared over the days they existed. */
export function plansFor(pockets: Doc<"pockets">[], window: Window, entries: Doc<"moneyEntries">[]): PocketPlan[] {
  const spent = spentByPocket(spendsOf(entries), { start: window.from, end: window.period.end });
  const live = pockets.filter((p) => (!p.archivedDay || spent.has(p._id)) && p.fromDay <= window.period.end);
  const plans: PocketPlan[] = live.map((p) => {
    const joined = p.fromDay > window.from ? p.fromDay : window.from;
    return {
      pocketId: p._id,
      name: p.name,
      capPence: prorate(p.capPence, window.period, joined),
      leftover: p.archivedDay ? "none" : p.leftover,
      uncapped: p.capPence === 0,
    };
  });
  // Spending nobody has sorted yet counts against the period all the same
  if (spent.get("")) plans.push({ pocketId: "", name: "Not yet sorted", capPence: 0, leftover: "none" });
  return plans;
}

export function carriedInto(closes: Doc<"periodCloses">[], window: Window): Map<string, number> {
  const before = closes.find((c) => c.end === addDays(window.from, -1));
  return new Map((before?.lines ?? []).filter((l) => l.rolledPence > 0).map((l) => [l.pocketId, l.rolledPence]));
}

/** Parts must add up to the entry, and every pocket named must be the user's. */
export function checkParts(
  parts: { pocketId?: Id<"pockets">; pence: number }[],
  pence: number,
  pockets: Doc<"pockets">[]
): Part[] {
  const total = parts.reduce((sum, p) => sum + p.pence, 0);
  const sound = parts.every((p) => Number.isInteger(p.pence) && p.pence > 0 && (!p.pocketId || pockets.some((own) => own._id === p.pocketId)));
  if (!sound || total !== pence) throw new Error("The pocket amounts must add up to the total");
  return parts;
}
