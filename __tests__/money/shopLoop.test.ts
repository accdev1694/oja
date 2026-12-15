import { boughtTotal } from "../../convex/insights/trip";
import { sanitizeReceiptItems } from "../../convex/lib/receiptItems";
import { syncOne } from "../../convex/money/receipts";
import { start } from "../../convex/money/setup";
import { planned } from "../../convex/money/shop";
import { finishTrip } from "../../convex/shoppingLists/trip";
import { run, world } from "../mocks/moneyWorld";

jest.mock("../../convex/lib/featureGating", () => ({ requireFeature: jest.fn(async () => ({ allowed: true })) }));

const setup = {
  cycleStartDay: 1, wholePeriod: true, balancePence: 100000,
  pockets: [{ templateKey: "groceries", capPence: 30000 }, { templateKey: "household", capPence: 5000 }],
};

async function shopper() {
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
  const pocket = (key: string) => w.tables.pockets.find((p) => p.templateKey === key)!._id;
  const receipt = (total: number) =>
    w.ctx.db.insert("receipts", {
      userId: w.people.ann, listId, storeName: "Tesco", total, items: [], purchaseDate: Date.now(), processingStatus: "completed",
    });
  const entries = () => w.tables.moneyEntries ?? [];
  return { w, listId, pocket, receipt, entries };
}

describe("finishing a shop without a receipt", () => {
  it("records the till total once, split by what was ticked", async () => {
    const s = await shopper();
    const first = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(first.recorded).toBe(true);
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 800, listId: s.listId, merchant: "Tesco" });
    expect(s.entries()[0].parts).toEqual(
      expect.arrayContaining([{ pocketId: s.pocket("groceries"), pence: 600 }, { pocketId: s.pocket("household"), pence: 200 }])
    );
    const again = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(again.recorded).toBe(false);
    expect(s.entries()).toHaveLength(1);
  });

  it("records nothing when no total was typed", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId });
    expect(s.entries()).toHaveLength(0);
  });

  it("gives way to the receipt scanned afterwards", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    const receiptId = await s.receipt(8.45);
    await run(syncOne, s.w.ctx, { receiptId });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 845, receiptId });
  });

  it("does not add a typed total over the list's own receipt", async () => {
    const s = await shopper();
    await run(syncOne, s.w.ctx, { receiptId: await s.receipt(8.45) });
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(done.recorded).toBe(false);
    expect(s.entries()).toHaveLength(1);
  });
});

describe("planned shops", () => {
  it("shows what open lists will take from each pocket", async () => {
    const s = await shopper();
    const rows = await run(planned, s.w.ctx, {});
    expect(rows).toEqual(
      expect.arrayContaining([
        { pocketId: s.pocket("groceries"), pence: 1100, lists: 1 },
        { pocketId: s.pocket("household"), pence: 100, lists: 1 },
      ])
    );
  });
});

describe("what was really bought", () => {
  it("counts ticked items only, and says nothing when none were", () => {
    expect(boughtTotal([{ isChecked: true, estimatedPrice: 2, quantity: 3 }, { isChecked: false, estimatedPrice: 9, quantity: 1 }])).toBe(6);
    expect(boughtTotal([{ isChecked: false, estimatedPrice: 9, quantity: 1 }])).toBeNull();
  });

  it("keeps receipt categories to the names pockets match on", () => {
    const [item] = sanitizeReceiptItems([{ name: "Fairy", totalPrice: 1, category: "household" }]);
    expect(item.category).toBe("Household & Cleaning");
  });
});
