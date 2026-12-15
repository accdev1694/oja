import { query } from "../_generated/server";
import { optionalUser } from "./helpers";
import { boughtTotal } from "./trip";
import { closesOf, personalOf, profileOf, savingsOf } from "../money/helpers";

const MILESTONES = [50, 100, 200, 500, 1000];

function milestone(total: number) {
  const nextMilestone = MILESTONES.find((m) => m > total) ?? MILESTONES[MILESTONES.length - 1];
  const previous = MILESTONES.filter((m) => m <= total).pop() ?? 0;
  const progress = nextMilestone > previous ? Math.min(((total - previous) / (nextMilestone - previous)) * 100, 100) : 100;
  return { nextMilestone, milestoneProgress: Math.max(0, Math.round(progress)) };
}

export const getSavingsJar = query({
  args: {},
  handler: async (ctx) => {
    const user = await optionalUser(ctx);
    if (!user) return { totalSaved: 0, tripsCount: 0, averageSaved: 0, nextMilestone: 50, milestoneProgress: 0 };

    // With pockets there is one savings figure, and it is the pot
    const own = await personalOf(ctx, user._id);
    if (own && (await profileOf(ctx, own._id))) {
      const total = (await savingsOf(ctx, own._id, await closesOf(ctx, own._id))) / 100;
      return { totalSaved: total, tripsCount: 0, averageSaved: 0, fromPockets: true, ...milestone(total) };
    }

    const completedLists = await ctx.db
      .query("shoppingLists")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();

    const completed = completedLists.filter((l) => l.status === "completed" && l.budget);

    let totalSaved = 0;
    let tripsCount = 0;

    // Batch fetch all listItems for completed lists (avoid N+1)
    const listIds = completed.map(l => l._id);
    const allListItems = listIds.length > 0
      ? await ctx.db
          .query("listItems")
          .withIndex("by_list")
          .collect()
          .then(items => items.filter(item => listIds.includes(item.listId)))
      : [];

    for (const list of completed) {
      const items = allListItems.filter(item => item.listId === list._id);

      const spent = boughtTotal(items);
      if (spent === null) continue;

      const saved = (list.budget || 0) - spent;
      if (saved > 0) {
        totalSaved += saved;
        tripsCount++;
      }
    }

    return {
      totalSaved: Math.round(totalSaved * 100) / 100,
      tripsCount,
      averageSaved: tripsCount > 0 ? Math.round((totalSaved / tripsCount) * 100) / 100 : 0,
      ...milestone(totalSaved),
    };
  },
});
