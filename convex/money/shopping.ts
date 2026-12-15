/** Before the shop: does this list fit what is left in its pockets? */

import { v } from "convex/values";
import { query, QueryCtx } from "../_generated/server";
import { normalizeCategory } from "../lib/categoryNormalizer";
import { ListLine, whatToDefer } from "../lib/money/budget";
import { toPence } from "../lib/money/pence";
import { isDay, ukDay } from "../lib/money/period";
import { getUserListPermissions } from "../partners/helpers";
import { getCurrentUser } from "../lib/auth";
import { optionalMoney, receiptSpaceOf } from "./helpers";
import { standing } from "./overview";

/** A list is checked against the pockets that take this person's receipts. */
async function receiptSpaceFor(ctx: QueryCtx) {
  const user = await getCurrentUser(ctx);
  return user ? await receiptSpaceOf(ctx, user._id) : null;
}

export const listCheck = query({
  args: { listId: v.id("shoppingLists"), today: v.string() },
  handler: async (ctx, args) => {
    const money = await optionalMoney(ctx, (await receiptSpaceFor(ctx))?._id);
    if (!money) return null;
    const perms = await getUserListPermissions(ctx, args.listId, money.user._id);
    if (!perms.canView) return null;
    // Once the shop is over, the money is in the ledger and the list has nothing to add
    const list = await ctx.db.get(args.listId);
    if (!list || list.status === "completed" || list.status === "archived") return null;
    const { cards, pockets } = await standing(ctx, money.profile, isDay(args.today) ? args.today : ukDay());
    const items = await ctx.db.query("listItems").withIndex("by_list", (q) => q.eq("listId", args.listId)).collect();

    const groceries = pockets.find((p) => p.templateKey === "groceries" && !p.archivedDay);
    const wanted = new Map<string, ListLine[]>();
    const trolley = new Map<string, number>();
    // Ticked items are in the trolley but not yet paid for, so they still count
    for (const item of items) {
      const category = item.category ? normalizeCategory(item.category) : undefined;
      const home = pockets.find((p) => !p.archivedDay && category && p.categories.includes(category)) ?? groceries;
      const pence = toPence((item.estimatedPrice ?? 0) * item.quantity);
      if (!home || pence <= 0) continue;
      if (item.isChecked) trolley.set(home._id, (trolley.get(home._id) ?? 0) + pence);
      wanted.set(home._id, [...(wanted.get(home._id) ?? []), { id: item._id, name: item.name, pence, priority: item.priority }]);
    }

    return cards
      .filter((card) => !card.uncapped && wanted.has(card.pocketId))
      .map((card) => {
        const lines = wanted.get(card.pocketId)!;
        const listPence = lines.reduce((sum, l) => sum + l.pence, 0);
        const trolleyPence = trolley.get(card.pocketId) ?? 0;
        // Only what is not yet in the trolley can be left for later
        const waiting = lines.filter((l) => !items.find((i) => i._id === l.id)?.isChecked);
        const { deferred, shortPence } = whatToDefer(waiting, card.leftPence - trolleyPence);
        return {
          pocketId: card.pocketId,
          name: card.name,
          color: card.color,
          leftPence: card.leftPence,
          listPence,
          trolleyPence,
          afterPence: card.leftPence - listPence,
          deferred: deferred.map((d) => ({ id: d.id, name: d.name, pence: d.pence })),
          shortPence,
          daysLeft: card.daysLeft,
        };
      })
      .sort((a, b) => a.afterPence - b.afterPence);
  },
});
