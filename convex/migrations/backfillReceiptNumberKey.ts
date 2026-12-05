import { internalMutation } from "../_generated/server";
import { numberKey } from "../lib/receiptMatch";

const BATCH = 500;

/** Gives earlier scan records the key used to look a printed receipt number up. Safe to re-run. */
export const run = internalMutation({
  args: {},
  handler: async (ctx) => {
    const waiting = await ctx.db
      .query("receiptHashes")
      .filter((q) => q.and(q.neq(q.field("receiptNumber"), undefined), q.eq(q.field("numberKey"), undefined)))
      .take(BATCH);
    let updated = 0;
    for (const record of waiting) {
      const key = numberKey(record.receiptNumber);
      if (!key) continue;
      await ctx.db.patch(record._id, { numberKey: key });
      updated++;
    }
    return { updated, more: waiting.length === BATCH };
  },
});
