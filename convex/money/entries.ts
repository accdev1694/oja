/** Adding, correcting and importing money in and out. */

import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { mutation, MutationCtx } from "../_generated/server";
import { merchantKey } from "../lib/money/categorize";
import { findTwin } from "../lib/money/ledger";
import { assertAmount } from "../lib/money/pence";
import { addDays, isDay, ukDay } from "../lib/money/period";
import { readStatement } from "../lib/money/statement";
import { directionValidator, partValidator } from "../schema/money";
import { recloseDay, recloseDays } from "./close";
import { checkParts, entriesBetween, ownPocket, pocketsOf, requireMoney } from "./helpers";
import { recordTransactions } from "./record";

const MOST_LINES = 500;

function checkDay(day: string) {
  if (!isDay(day) || day > addDays(ukDay(), 1)) throw new Error("Choose a date that has happened");
  return day;
}

const cleanText = (text: string, most: number) => text.trim().replace(/\s+/g, " ").slice(0, most);

async function ownEntry(ctx: MutationCtx, spaceId: Id<"moneySpaces">, entryId: Id<"moneyEntries">) {
  const entry = await ctx.db.get(entryId);
  if (!entry || entry.spaceId !== spaceId) throw new Error("Not found");
  return entry;
}

export const add = mutation({
  args: {
    spaceId: v.optional(v.id("moneySpaces")),
    direction: directionValidator,
    pence: v.number(),
    merchant: v.string(),
    day: v.optional(v.string()),
    note: v.optional(v.string()),
    pocketId: v.optional(v.id("pockets")),
  },
  handler: async (ctx, args) => {
    const { user, space, profile } = await requireMoney(ctx, args.spaceId);
    const pence = assertAmount(args.pence);
    const day = checkDay(args.day ?? ukDay());
    if (args.pocketId) await ownPocket(ctx, space._id, args.pocketId);
    const merchant = cleanText(args.merchant, 80) || (args.direction === "in" ? "Money in" : "Spend");
    const now = Date.now();
    const parts = args.direction === "out" || args.pocketId ? [{ pocketId: args.pocketId, pence }] : [];

    // The same payment may already be here from a receipt: it is not spent twice
    const nearby = await entriesBetween(ctx, space._id, addDays(day, -3), addDays(day, 3));
    const twin = findTwin({ day, direction: args.direction, pence, merchant, source: "manual" }, nearby.filter((e) => e.source === "import" || e.source === "bank"));
    if (twin && merchantKey(twin.merchant) === merchantKey(merchant)) {
      await ctx.db.patch(twin._id, { parts, note: args.note ? cleanText(args.note, 120) : twin.note, updatedAt: now });
      await recloseDay(ctx, space._id, twin.day);
      return { entryId: twin._id, joined: true };
    }

    const entryId = await ctx.db.insert("moneyEntries", {
      spaceId: space._id,
      addedBy: user._id,
      day,
      direction: args.direction,
      pence,
      merchant,
      note: args.note ? cleanText(args.note, 120) || undefined : undefined,
      parts,
      source: "manual",
      createdAt: now,
      updatedAt: now,
    });
    if (day >= profile.startDay) await recloseDay(ctx, space._id, day);
    return { entryId, joined: false };
  },
});

/** Chooses which pockets paid, and optionally remembers it for the payee. */
export const assign = mutation({
  args: { spaceId: v.optional(v.id("moneySpaces")), entryId: v.id("moneyEntries"), parts: v.array(partValidator), remember: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const { space } = await requireMoney(ctx, args.spaceId);
    const entry = await ownEntry(ctx, space._id, args.entryId);
    const pockets = await pocketsOf(ctx, space._id);
    const parts = checkParts(args.parts, entry.pence, pockets);
    await ctx.db.patch(entry._id, { parts: args.parts, transfer: undefined, updatedAt: Date.now() });

    const only = parts.length === 1 ? args.parts[0].pocketId : undefined;
    const key = merchantKey(entry.merchant);
    let alsoSorted = 0;
    const resort = new Set<string>([entry.day]);
    if (args.remember && only && key) {
      const rule = await ctx.db.query("payeeRules").withIndex("by_space_key", (q) => q.eq("spaceId", space._id).eq("merchantKey", key)).first();
      if (rule) await ctx.db.patch(rule._id, { pocketId: only });
      else await ctx.db.insert("payeeRules", { spaceId: space._id, merchantKey: key, pocketId: only });
      // The same payee still waiting to be sorted goes there too
      const recent = await entriesBetween(ctx, space._id, addDays(entry.day, -92));
      for (const other of recent) {
        const waiting = other._id !== entry._id && other.direction === "out" && !other.transfer && other.parts.length === 1 && !other.parts[0].pocketId;
        if (!waiting || merchantKey(other.merchant) !== key) continue;
        await ctx.db.patch(other._id, { parts: [{ pocketId: only, pence: other.pence }], updatedAt: Date.now() });
        resort.add(other.day);
        alsoSorted++;
      }
    }
    await recloseDays(ctx, space._id, resort);
    return { alsoSorted };
  },
});

/** Marks a line as the user's own money moving between accounts. */
export const markTransfer = mutation({
  args: { spaceId: v.optional(v.id("moneySpaces")), entryId: v.id("moneyEntries") },
  handler: async (ctx, args) => {
    const { space } = await requireMoney(ctx, args.spaceId);
    const entry = await ownEntry(ctx, space._id, args.entryId);
    await ctx.db.patch(entry._id, { transfer: true, parts: [], updatedAt: Date.now() });
    await recloseDay(ctx, space._id, entry.day);
  },
});

export const remove = mutation({
  args: { spaceId: v.optional(v.id("moneySpaces")), entryId: v.id("moneyEntries") },
  handler: async (ctx, args) => {
    const { space } = await requireMoney(ctx, args.spaceId);
    const entry = await ownEntry(ctx, space._id, args.entryId);
    await ctx.db.delete(entry._id);
    await recloseDay(ctx, space._id, entry.day);
  },
});

export const importStatement = mutation({
  args: { spaceId: v.optional(v.id("moneySpaces")), text: v.string() },
  handler: async (ctx, args) => {
    const { user, profile } = await requireMoney(ctx, args.spaceId);
    const statement = readStatement(args.text);
    if (statement.transactions.length > MOST_LINES) throw new Error(`That file has over ${MOST_LINES} payments. Export a shorter date range.`);
    return { ...(await recordTransactions(ctx, profile, statement.transactions, "import", user._id)), skipped: statement.skipped };
  },
});
