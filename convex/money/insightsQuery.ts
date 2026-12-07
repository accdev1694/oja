/** Spending insights and general guidance, worked out from the user's own pockets. */

import { v } from "convex/values";
import { query } from "../_generated/server";
import { insightsFor } from "../lib/money/insights";
import { isDay, ukDay } from "../lib/money/period";
import { optionalMoney, savingsOf, spaceArg } from "./helpers";
import { standing } from "./overview";

export const insights = query({
  args: { today: v.string(), spaceId: spaceArg },
  handler: async (ctx, args) => {
    const money = await optionalMoney(ctx, args.spaceId);
    if (!money) return [];
    const today = isDay(args.today) ? args.today : ukDay();
    const { cards, closes, entries } = await standing(ctx, money.profile, today);
    const last = closes.length ? closes.reduce((a, b) => (a.end > b.end ? a : b)) : undefined;
    return insightsFor({
      today,
      cards,
      savingsPence: await savingsOf(ctx, money.space._id, closes),
      hasGoal: !!money.profile.goalPence,
      unsorted: entries.filter((e) => !e.transfer && e.direction === "out" && e.parts.some((p) => !p.pocketId)).length,
      lastClose: last
        ? { sweptPence: last.sweptPence, withheldPence: last.withheldPence, lines: last.lines.map((l) => ({ name: l.name, savedPence: l.savedPence })) }
        : undefined,
    });
  },
});
