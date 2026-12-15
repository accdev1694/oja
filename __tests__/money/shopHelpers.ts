import { start } from "../../convex/money/setup";
import { recordShop } from "../../convex/money/shop";
import { run, world } from "../mocks/moneyWorld";

const setup = {
  cycleStartDay: 1, wholePeriod: true, balancePence: 100000,
  pockets: [{ templateKey: "groceries", capPence: 30000 }, { templateKey: "household", capPence: 5000 }],
};

export async function shopper() {
  const w = world();
  w.as("ann");
  await run(start, w.ctx, setup);
  const listId = (await w.ctx.db.insert("shoppingLists", {
    userId: w.people.ann, name: "Weekly", status: "active", storeName: "Tesco", updatedAt: Date.now(),
  }));
  const item = (name: string, category: string, estimatedPrice: number, isChecked: boolean) =>
    w.ctx.db.insert("listItems", { listId, userId: w.people.ann, name, category, quantity: 1, estimatedPrice, isChecked });
  await item("Milk", "Dairy & Eggs", 3, true);
  await item("Washing Up Liquid", "Household & Cleaning", 1, true);
  await item("Steak", "Meat & Fish", 8, false);
  // The period starts long ago, so a receipt dated days back is still counted whatever today is
  await w.ctx.db.patch(w.tables.moneyProfiles[0]._id, { startDay: "2000-01-01" });
  const pocket = (key: string) => w.tables.pockets.find((p) => p.templateKey === key)!._id;
  const receipt = (total: number) =>
    w.ctx.db.insert("receipts", {
      userId: w.people.ann, listId, storeName: "Tesco", total, items: [], purchaseDate: Date.now(), processingStatus: "completed",
    });
  const entries = () => w.tables.moneyEntries ?? [];
  return { w, listId, pocket, receipt, entries };
}

/** Runs what finishing a shop handed to the scheduler, as the server would a moment later */
export async function settle(s: Awaited<ReturnType<typeof shopper>>) {
  const jobs = s.w.queued.splice(0);
  for (const job of jobs) await run(recordShop, s.w.ctx, job.args);
  return jobs.length;
}

export const sum = (rows: Record<string, unknown>[]) => rows.reduce((n, r) => n + Number(r.pence), 0);
export const partsOf = (entry: Record<string, unknown>) => entry.parts as { pence: number }[];

