/**
 * The one door into the ledger for payments that arrive from outside: a
 * statement file today, a bank connection later.
 */

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { choosePocket } from "../lib/money/categorize";
import { findTwin, looksLikeOwnTransfer } from "../lib/money/ledger";
import { addDays } from "../lib/money/period";
import type { Transaction } from "../lib/money/statement";
import { recloseDays } from "./close";
import { entriesBetween, pocketsOf } from "./helpers";

export async function rulesOf(ctx: MutationCtx, userId: Id<"users">) {
  return await ctx.db.query("payeeRules").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
}

export interface Recorded {
  added: number;
  /** Already in the ledger from an earlier import */
  known: number;
  /** Joined to a receipt or a spend typed by hand */
  matched: number;
  unsorted: number;
  tooOld: number;
}

export async function recordTransactions(
  ctx: MutationCtx,
  profile: Doc<"moneyProfiles">,
  transactions: Transaction[],
  source: "import" | "bank"
): Promise<Recorded> {
  const result: Recorded = { added: 0, known: 0, matched: 0, unsorted: 0, tooOld: 0 };
  const wanted = transactions.filter((t) => t.day >= profile.startDay);
  result.tooOld = transactions.length - wanted.length;
  if (wanted.length === 0) return result;

  const { userId } = profile;
  const pockets = (await pocketsOf(ctx, userId)).filter((p) => !p.archivedDay);
  const rules = await rulesOf(ctx, userId);
  const earliest = wanted.reduce((day, t) => (t.day < day ? t.day : day), wanted[0].day);
  const nearby = await entriesBetween(ctx, userId, addDays(earliest, -4));
  const touched = new Set<string>();

  for (const t of wanted) {
    const seen = await ctx.db
      .query("moneyEntries")
      .withIndex("by_user_external", (q) => q.eq("userId", userId).eq("externalId", t.externalId))
      .first();
    if (seen) {
      result.known++;
      continue;
    }
    const twin = findTwin({ ...t, source }, nearby);
    if (twin) {
      await ctx.db.patch(twin._id, { externalId: t.externalId, updatedAt: Date.now() });
      twin.externalId = t.externalId;
      result.matched++;
      continue;
    }
    const transfer = looksLikeOwnTransfer(t.merchant);
    const pocket = t.direction === "out" && !transfer ? choosePocket(t.merchant, pockets, rules) : undefined;
    const now = Date.now();
    const entry = {
      userId,
      day: t.day,
      direction: t.direction,
      pence: t.pence,
      merchant: t.merchant,
      parts: t.direction === "out" && !transfer ? [{ pocketId: pocket?._id, pence: t.pence }] : [],
      transfer: transfer || undefined,
      source,
      externalId: t.externalId,
      createdAt: now,
      updatedAt: now,
    };
    const id = await ctx.db.insert("moneyEntries", entry);
    nearby.push({ ...entry, _id: id, _creationTime: now });
    touched.add(t.day);
    result.added++;
    if (t.direction === "out" && !transfer && !pocket) result.unsorted++;
  }
  await recloseDays(ctx, userId, touched);
  return result;
}
