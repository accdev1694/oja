/**
 * One-off: teaches the app from receipts scanned before learning ran on every
 * scan, and takes out the impossible pint sizes already stored. Safe to run twice.
 *
 *   npx convex run receipts/backfill:run '{}'
 */

import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, MutationCtx } from "../_generated/server";
import { isValidSize } from "../lib/itemNameParser";
import { saveOwnHistory } from "./history";
import { shareReceiptPrices } from "./share";

const PAGE = 50;
/** A receipt costs hundreds of reads, so far fewer fit in one run */
const RECEIPTS = 5;
const STAGES = ["receipts", "prices", "variants", "pantry"] as const;
type Stage = (typeof STAGES)[number];

const impossible = (size?: string, unit?: string) =>
  !!size && !!unit && ["pt", "pint", "pints"].includes(unit.toLowerCase()) && !isValidSize(size, unit);

const unsized = <T extends { size?: string; unit?: string }>(line: T): T =>
  impossible(line.size, line.unit) ? { ...line, size: undefined, unit: undefined } : line;

async function receiptsPage(ctx: MutationCtx, cursor: string | null) {
  const page = await ctx.db.query("receipts").paginate({ cursor, numItems: RECEIPTS });
  for (const found of page.page) {
    const items = found.items.map(unsized);
    const readLines = found.readLines?.map(unsized);
    if (items.some((l, i) => l !== found.items[i]) || readLines?.some((l, i) => l !== found.readLines?.[i])) {
      await ctx.db.patch(found._id, { items, ...(readLines && { readLines }) });
    }
    if (found.processingStatus !== "completed" || found.isAdminSeed) continue;

    await saveOwnHistory(ctx, { ...found, items, readLines });
    if (found.isHidden) continue;
    // Old receipts are not matched to today's lists again
    if (!found.learnedAt) await ctx.db.patch(found._id, { learnedAt: Date.now() });
    await shareReceiptPrices(ctx, found._id);
  }
  return page;
}

async function pricesPage(ctx: MutationCtx, cursor: string | null) {
  const page = await ctx.db.query("currentPrices").paginate({ cursor, numItems: PAGE });
  for (const row of page.page) {
    if (impossible(row.size, row.unit)) await ctx.db.patch(row._id, { size: undefined, unit: undefined });
  }
  return page;
}

async function variantsPage(ctx: MutationCtx, cursor: string | null) {
  const page = await ctx.db.query("itemVariants").paginate({ cursor, numItems: PAGE });
  for (const row of page.page) {
    // A size nobody sells is not a variant of anything
    if (impossible(row.size, row.unit)) await ctx.db.delete(row._id);
  }
  return page;
}

async function pantryPage(ctx: MutationCtx, cursor: string | null) {
  const page = await ctx.db.query("pantryItems").paginate({ cursor, numItems: PAGE });
  for (const row of page.page) {
    if (impossible(row.defaultSize, row.defaultUnit)) {
      await ctx.db.patch(row._id, { defaultSize: undefined, defaultUnit: undefined });
    }
  }
  return page;
}

const PAGES: Record<Stage, typeof receiptsPage | typeof pricesPage | typeof variantsPage | typeof pantryPage> = {
  receipts: receiptsPage,
  prices: pricesPage,
  variants: variantsPage,
  pantry: pantryPage,
};

export const run = internalMutation({
  args: {
    stage: v.optional(v.union(v.literal("receipts"), v.literal("prices"), v.literal("variants"), v.literal("pantry"))),
    cursor: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ stage: Stage; seen: number }> => {
    const stage = args.stage ?? "receipts";
    const page = await PAGES[stage](ctx, args.cursor ?? null);
    const next = page.isDone ? STAGES[STAGES.indexOf(stage) + 1] : stage;
    if (next) {
      await ctx.scheduler.runAfter(0, internal.receipts.backfill.run, {
        stage: next,
        ...(!page.isDone && { cursor: page.continueCursor }),
      });
    }
    return { stage, seen: page.page.length };
  },
});
