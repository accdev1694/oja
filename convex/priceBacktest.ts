/**
 * How close the estimates come to real prices. Each receipt price is hidden in
 * turn and estimated from everything else, then compared with what was paid.
 * Run: npx convex run priceBacktest:run '{"aiSample": 20}'
 */

import { v } from "convex/values";
import { internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { anchorPrice, boundedGuess } from "./lib/priceAnchors";
import { sizeLabel } from "./lib/sameSize";
import { gatherEvidence } from "./priceEvidence";
import { pricePrompt } from "./ai/pricePrompt";
import { smartGenerateInstrumented, stripCodeBlocks } from "./ai/shared";
import { summarize, Trial, Score } from "./lib/backtestScore";

const MAX_ROWS = 150;
const MAX_AI = 40;

interface Case {
  name: string;
  size?: string;
  store?: string;
  region?: string;
  actual: number;
  anchored?: number;
  basis?: string;
}

export const cases = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<Case[]> => {
    const rows = await ctx.db.query("currentPrices").withIndex("by_updated").order("desc").take(1000);
    const real = rows.filter((row) => row.reportCount > 0 && row.unitPrice > 0).slice(0, Math.min(args.limit ?? MAX_ROWS, MAX_ROWS));
    const found: Case[] = [];
    for (const row of real) {
      const size = sizeLabel(row.size, row.unit);
      const evidence = await gatherEvidence(ctx, null, { name: row.itemName, size });
      // The row being tested is hidden: same shop, area and day means the same sighting
      const others = evidence.filter((e) => e.date <= row.lastSeenDate && !(e.price === row.unitPrice && e.date === row.lastSeenDate && e.storeId === row.normalizedStoreId));
      const anchor = anchorPrice({ name: row.itemName, size, storeId: row.normalizedStoreId, region: row.region }, others, row.lastSeenDate);
      found.push({ name: row.itemName, size, store: row.storeName, region: row.region, actual: row.unitPrice, anchored: anchor?.price, basis: anchor?.basis });
    }
    return found;
  },
});

export const run = internalAction({
  args: { aiSample: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ receiptPrices: number; fromEvidence: Score; byBasis: Record<string, Score>; aiAlone?: Score }> => {
    const all: Case[] = await ctx.runQuery(internal.priceBacktest.cases, {});
    const anchored: Trial[] = all.map((c) => ({ actual: c.actual, estimate: c.anchored }));
    const byBasis: Record<string, Score> = {};
    for (const basis of new Set(all.flatMap((c) => c.basis ?? []))) {
      byBasis[basis] = summarize(all.filter((c) => c.basis === basis).map((c) => ({ actual: c.actual, estimate: c.anchored })));
    }

    const asked: Trial[] = [];
    for (const c of all.slice(0, Math.min(args.aiSample ?? 0, MAX_AI))) {
      try {
        const prompt = pricePrompt({ itemName: c.name, size: c.size, store: c.store, region: c.region, evidence: [] });
        const { result } = await smartGenerateInstrumented(prompt, "priceBacktest", { temperature: 0.3, json: true });
        asked.push({ actual: c.actual, estimate: boundedGuess(JSON.parse(stripCodeBlocks(result)).estimatedPrice) });
      } catch (error) {
        console.warn("[backtest] no AI answer", error);
        asked.push({ actual: c.actual });
      }
    }
    return { receiptPrices: all.length, fromEvidence: summarize(anchored), byBasis, ...(asked.length > 0 && { aiAlone: summarize(asked) }) };
  },
});
