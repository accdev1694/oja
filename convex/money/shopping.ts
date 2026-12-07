/** Before the shop: does this list fit what is left in its pockets? */

import { v } from "convex/values";
import { query } from "../_generated/server";
import { ListLine, whatToDefer } from "../lib/money/budget";
import { toPence } from "../lib/money/pence";
import { isDay, ukDay } from "../lib/money/period";
import { getUserListPermissions } from "../partners/helpers";
import { optionalMoney } from "./helpers";
import { standing } from "./overview";

export const listCheck = query({
  args: { listId: v.id("shoppingLists"), today: v.string() },
  handler: async (ctx, args) => {
    const money = await optionalMoney(ctx);
    if (!money) return null;
    const perms = await getUserListPermissions(ctx, args.listId, money.user._id);
    if (!perms.canView) return null;
    const { cards, pockets } = await standing(ctx, money.profile, isDay(args.today) ? args.today : ukDay());
    const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", args.listId)).collect();
    const waiting = items.filter((item) => !item.isChecked);

    const groceries = pockets.find((p) => p.templateKey === "groceries" && !p.archivedDay);
    const wanted = new Map<string, ListLine[]>();
    for (const item of waiting) {
      const home = pockets.find((p) => !p.archivedDay && item.category && p.categories.includes(item.category)) ?? groceries;
      const pence = toPence((item.estimatedPrice ?? 0) * item.quantity);
      if (!home || pence <= 0) continue;
      wanted.set(home._id, [...(wanted.get(home._id) ?? []), { id: item._id, name: item.name, pence, priority: item.priority }]);
    }

    return cards
      .filter((card) => !card.uncapped && wanted.has(card.pocketId))
      .map((card) => {
        const lines = wanted.get(card.pocketId)!;
        const listPence = lines.reduce((sum, l) => sum + l.pence, 0);
        const { deferred, shortPence } = whatToDefer(lines, card.leftPence);
        return {
          pocketId: card.pocketId,
          name: card.name,
          color: card.color,
          leftPence: card.leftPence,
          listPence,
          afterPence: card.leftPence - listPence,
          deferred: deferred.map((d) => ({ id: d.id, name: d.name, pence: d.pence })),
          shortPence,
          daysLeft: card.daysLeft,
        };
      })
      .sort((a, b) => a.afterPence - b.afterPence);
  },
});
