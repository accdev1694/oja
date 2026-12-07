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

export async function rulesOf(ctx: MutationCtx, spaceId: Id<"moneySpaces">) {
  return await ctx.db.query("payeeRules").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect();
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
  source: "import" | "bank",
  addedBy?: Id<"users">
): Promise<Recorded> {
  const result: Recorded = { added: 0, known: 0, matched: 0, unsorted: 0, tooOld: 0 };
  const wanted = transactions.filter((t) => t.day >= profile.startDay);
  result.tooOld = transactions.length - wanted.length;
  if (wanted.length === 0) return result;

  const { spaceId } = profile;
  const pockets = (await pocketsOf(ctx, spaceId)).filter((p) => !p.archivedDay);
  const rules = await rulesOf(ctx, spaceId);
  const earliest = wanted.reduce((day, t) => (t.day < day ? t.day : day), wanted[0].day);
  // Each member's bank is their own: a statement line only ever matches their entries
  const theirs = (e: { addedBy?: typeof addedBy }) => !addedBy || !e.addedBy || e.addedBy === addedBy;
  const nearby = (await entriesBetween(ctx, spaceId, addDays(earliest, -4))).filter(theirs);
  const touched = new Set<string>();

  for (const t of wanted) {
    const seen = await ctx.db
      .query("moneyEntries")
      .withIndex("by_space_external", (q) => q.eq("spaceId", spaceId).eq("externalId", t.externalId))
      .collect();
    if (seen.some(theirs)) {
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
      spaceId,
      addedBy,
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
  await recloseDays(ctx, spaceId, touched);
  return result;
}
