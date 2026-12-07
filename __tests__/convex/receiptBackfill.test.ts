/** The one-off backfill: history and shared prices from old receipts, bad sizes out. */
import { run } from "../../convex/receipts/backfill";
import { saveOwnHistory } from "../../convex/receipts/history";
import { shareReceiptPrices } from "../../convex/receipts/share";

jest.mock("../../convex/receipts/history", () => ({ saveOwnHistory: jest.fn() }));
jest.mock("../../convex/receipts/share", () => ({ shareReceiptPrices: jest.fn() }));

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };

function ctxOf(rows: Row[]) {
  const patch = jest.fn();
  const remove = jest.fn();
  const runAfter = jest.fn();
  const db = { query: () => ({ paginate: async () => ({ page: rows, isDone: true, continueCursor: "" }) }), patch, delete: remove };
  return { ctx: { db, scheduler: { runAfter } }, patch, remove, runAfter };
}

const go = (ctx: unknown, args: object) => (run as unknown as Handler)._handler(ctx, args);
const milk = { name: "Milk", size: "43pint", unit: "pint", unitPrice: 1.65 };

describe("receipt backfill", () => {
  beforeEach(() => jest.clearAllMocks());

  it("learns from a completed receipt and strips the impossible size", async () => {
    const { ctx, patch, runAfter } = ctxOf([{ _id: "r", processingStatus: "completed", items: [milk] }]);
    await go(ctx, {});
    expect(patch).toHaveBeenCalledWith("r", { items: [{ name: "Milk", unitPrice: 1.65 }] });
    expect(saveOwnHistory).toHaveBeenCalled();
    expect(shareReceiptPrices).toHaveBeenCalledWith(ctx, "r");
    expect(runAfter.mock.calls[0][2]).toEqual({ stage: "prices" });
  });

  it("leaves unfinished and seeded receipts alone, and shares nothing hidden", async () => {
    const { ctx } = ctxOf([
      { _id: "a", processingStatus: "pending", items: [] },
      { _id: "b", processingStatus: "completed", isAdminSeed: true, items: [] },
      { _id: "c", processingStatus: "completed", isHidden: true, items: [] },
    ]);
    await go(ctx, {});
    expect(saveOwnHistory).toHaveBeenCalledTimes(1);
    expect(shareReceiptPrices).not.toHaveBeenCalled();
  });

  it("deletes only the variant whose size nobody sells", async () => {
    const { ctx, remove } = ctxOf([
      { _id: "bad", size: "43pint", unit: "pint" },
      { _id: "good", size: "4 pints", unit: "pint" },
    ]);
    await go(ctx, { stage: "variants" });
    expect(remove.mock.calls).toEqual([["bad"]]);
  });
});
