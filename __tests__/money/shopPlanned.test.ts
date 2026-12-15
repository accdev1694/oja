import { boughtTotal } from "../../convex/insights/trip";
import { sanitizeReceiptItems } from "../../convex/lib/receiptItems";
import { ukDay } from "../../convex/lib/money/period";
import { planned } from "../../convex/money/shop";
import { listCheck } from "../../convex/money/shopping";
import { run } from "../mocks/moneyWorld";
import { shopper } from "./shopHelpers";

jest.mock("../../convex/lib/featureGating", () => ({ requireFeature: jest.fn(async () => ({ allowed: true })) }));

describe("planned shops", () => {
  it("shows what open lists will take from each pocket", async () => {
    const s = await shopper();
    const rows = await run(planned, s.w.ctx, { today: ukDay() });
    expect(rows).toEqual(
      expect.arrayContaining([
        { pocketId: s.pocket("groceries"), pence: 1100, lists: 1 },
        { pocketId: s.pocket("household"), pence: 100, lists: 1 },
      ])
    );
  });
});

describe("planned shops, continued", () => {
  it("leaves out lists nobody has touched for a fortnight", async () => {
    const s = await shopper();
    await s.w.ctx.db.patch(s.listId, { updatedAt: Date.now() - 20 * 24 * 60 * 60 * 1000 });
    expect(await run(planned, s.w.ctx, { today: ukDay() })).toEqual([]);
  });

  it("measures a fortnight from the day it is given", async () => {
    const s = await shopper();
    expect(await run(planned, s.w.ctx, { today: ukDay() })).not.toEqual([]);
    expect(await run(planned, s.w.ctx, { today: "2099-01-01" })).toEqual([]);
    expect(await run(planned, s.w.ctx, { today: "not a day" })).toEqual([]);
  });

  it("puts an item in its pocket however its category was spelled", async () => {
    const s = await shopper();
    const soap = s.w.tables.listItems.find((i) => i.name === "Washing Up Liquid")!;
    await s.w.ctx.db.patch(soap._id, { category: "household" });
    const rows = (await run(planned, s.w.ctx, { today: ukDay() })) as { pocketId: string; pence: number }[];
    expect(rows).toEqual(expect.arrayContaining([{ pocketId: s.pocket("household"), pence: 100, lists: 1 }]));
    const check = (await run(listCheck, s.w.ctx, { listId: s.listId, today: ukDay() })) as { pocketId: string; listPence: number }[];
    expect(check.find((c) => c.pocketId === s.pocket("household"))?.listPence).toBe(100);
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
