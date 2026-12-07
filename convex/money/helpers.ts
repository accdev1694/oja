/** Shared reading of one space's money tables: a person's own, or a joint one. */

import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getCurrentUser, requireCurrentUser } from "../lib/auth";
import type { Move, PocketPlan } from "../lib/money/budget";
import { prorate, spentByPocket } from "../lib/money/budget";
import type { Part } from "../lib/money/categorize";
import { balanceAt, spendsOf } from "../lib/money/ledger";
import { addDays, Period, periodOf } from "../lib/money/period";

/** Every money function takes this: absent means the person's own pockets. */
export const spaceArg = v.optional(v.id("moneySpaces"));

/** The spaces a person belongs to, their own first. */
export async function spacesOf(ctx: QueryCtx, userId: Id<"users">) {
  const rows = await ctx.db.query("moneyMembers").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  const spaces: { space: Doc<"moneySpaces">; member: Doc<"moneyMembers"> }[] = [];
  for (const member of rows) {
    const space = await ctx.db.get(member.spaceId);
    if (space) spaces.push({ space, member });
  }
  return spaces.sort((a, b) => (a.space.kind === b.space.kind ? a.space.createdAt - b.space.createdAt : a.space.kind === "personal" ? -1 : 1));
}

/** The person's own pockets, if they have set them up. */
export async function personalOf(ctx: QueryCtx, userId: Id<"users">) {
  return (await spacesOf(ctx, userId)).find((s) => s.space.kind === "personal")?.space ?? null;
}

/** The space asked for, if the person is in it, otherwise their own. */
export async function resolveSpace(ctx: QueryCtx, userId: Id<"users">, spaceId?: Id<"moneySpaces">) {
  const all = await spacesOf(ctx, userId);
  if (spaceId) return all.find((s) => s.space._id === spaceId)?.space ?? null;
  // Someone who only joined a joint space lands in it
  return all.find((s) => s.space.kind === "personal")?.space ?? all[0]?.space ?? null;
}

/**
 * Where this person's scanned receipts and shopping lists land. A joint space is
 * only ever chosen, never assumed: joining one must not start sharing receipts.
 */
export async function receiptSpaceOf(ctx: QueryCtx, userId: Id<"users">) {
  const rows = await ctx.db.query("moneyMembers").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  const chosen = rows.find((m) => m.takesReceipts);
  return chosen ? await ctx.db.get(chosen.spaceId) : await personalOf(ctx, userId);
}

export async function profileOf(ctx: QueryCtx, spaceId: Id<"moneySpaces">) {
  return await ctx.db.query("moneyProfiles").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).unique();
}

/** For queries: nothing for a signed-out user, a stranger to the space, or one who has not started. */
export async function optionalMoney(ctx: QueryCtx, spaceId?: Id<"moneySpaces">) {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  const space = await resolveSpace(ctx, user._id, spaceId);
  if (!space) return null;
  const profile = await profileOf(ctx, space._id);
  return profile ? { user, space, profile } : null;
}

export async function requireMoney(ctx: MutationCtx, spaceId?: Id<"moneySpaces">) {
  const user = await requireCurrentUser(ctx);
  const space = await resolveSpace(ctx, user._id, spaceId);
  if (!space) throw new Error(spaceId ? "You are not in that space" : "Set up your pockets first");
  const profile = await profileOf(ctx, space._id);
  if (!profile) throw new Error("Set up your pockets first");
  return { user, space, profile };
}

export async function pocketsOf(ctx: QueryCtx, spaceId: Id<"moneySpaces">) {
  const all = await ctx.db.query("pockets").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
  return all.sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function ownPocket(ctx: QueryCtx, spaceId: Id<"moneySpaces">, pocketId: Id<"pockets">) {
  const pocket = await ctx.db.get(pocketId);
  if (!pocket || pocket.spaceId !== spaceId) throw new Error("Pocket not found");
  return pocket;
}

export async function entriesBetween(ctx: QueryCtx, spaceId: Id<"moneySpaces">, from: string, to?: string) {
  return await ctx.db
    .query("moneyEntries")
    .withIndex("by_space_day", (q) => (to ? q.eq("spaceId", spaceId).gte("day", from).lte("day", to) : q.eq("spaceId", spaceId).gte("day", from)))
    .collect();
}

export async function closesOf(ctx: QueryCtx, spaceId: Id<"moneySpaces">) {
  return await ctx.db.query("periodCloses").withIndex("by_space_start", (q) => q.eq("spaceId", spaceId)).collect();
}

export async function savingsOf(ctx: QueryCtx, spaceId: Id<"moneySpaces">, closes?: Doc<"periodCloses">[]) {
  const swept = (closes ?? (await closesOf(ctx, spaceId))).reduce((sum, c) => sum + c.sweptPence, 0);
  const moves = await ctx.db.query("savingsMoves").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
  return swept + moves.reduce((sum, m) => sum + m.pence, 0);
}

export async function balanceOf(ctx: QueryCtx, profile: Doc<"moneyProfiles">, upTo?: string) {
  if (!profile.balanceDay) return undefined;
  if (upTo && upTo < profile.balanceDay && profile.balancePence !== undefined) {
    // The balance was set after this day: take back what moved in between
    const since = await entriesBetween(ctx, profile.spaceId, addDays(upTo, 1), profile.balanceDay);
    const inside = since.filter((e) => !e.transfer && (e.day < profile.balanceDay! || e.createdAt <= (profile.balanceSetAt ?? 0)));
    return profile.balancePence - inside.reduce((sum, e) => sum + (e.direction === "in" ? e.pence : -e.pence), 0);
  }
  const entries = await entriesBetween(ctx, profile.spaceId, profile.balanceDay);
  return balanceAt(profile, entries, upTo);
}

export async function movesFor(ctx: QueryCtx, spaceId: Id<"moneySpaces">, periodStart: string): Promise<Move[]> {
  return await ctx.db
    .query("pocketMoves")
    .withIndex("by_space_period", (q) => q.eq("spaceId", spaceId).eq("periodStart", periodStart))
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

/** Parts must add up to the entry, and every pocket named must be the space's. */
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

/** Names of the people in a space, for saying who added what. */
export async function memberNames(ctx: QueryCtx, spaceId: Id<"moneySpaces">) {
  const rows = await ctx.db.query("moneyMembers").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
  const names = new Map<Id<"users">, string>();
  for (const member of rows) {
    const user = await ctx.db.get(member.userId);
    if (user) names.set(user._id, user.name);
  }
  return names;
}
