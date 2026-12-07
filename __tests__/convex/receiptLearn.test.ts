/** Every completed scan teaches the app, once, without anyone pressing Save. */
import { apply, run } from "../../convex/receipts/learn";
import { saveOwnHistory } from "../../convex/receipts/history";
import { matchReceipt } from "../../convex/itemMatching/process";
import { bumpStreak } from "../../convex/insights/streaks";

jest.mock("../../convex/receipts/history", () => ({ saveOwnHistory: jest.fn() }));
jest.mock("../../convex/itemMatching/process", () => ({ matchReceipt: jest.fn() }));
jest.mock("../../convex/insights/streaks", () => ({ bumpStreak: jest.fn() }));
jest.mock("../../convex/currentPrices/refresh", () => ({ refreshActiveFrom: jest.fn(), improveArchivedFrom: jest.fn() }));

type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };

const learn = async (receipt: object) => {
  const patch = jest.fn();
  const ctx: object = {
    db: { get: async () => ({ _id: "r", userId: "u", processingStatus: "completed", ...receipt }), patch },
    scheduler: { runAfter: async () => (apply as unknown as Handler)._handler(ctx, { receiptId: "r" }) },
  };
  await (run as unknown as Handler)._handler(ctx, { receiptId: "r" });
  return patch;
};

describe("learning from a scan", () => {
  beforeEach(() => jest.clearAllMocks());

  it("records history, matches the list and counts the streak", async () => {
    const patch = await learn({});
    expect(saveOwnHistory).toHaveBeenCalled();
    expect(matchReceipt).toHaveBeenCalled();
    expect(bumpStreak).toHaveBeenCalled();
    expect(patch).toHaveBeenCalledWith("r", { learnedAt: expect.any(Number) });
  });

  it("rewrites history on a later save without matching or counting again", async () => {
    await learn({ learnedAt: 1 });
    expect(saveOwnHistory).toHaveBeenCalled();
    expect(matchReceipt).not.toHaveBeenCalled();
    expect(bumpStreak).not.toHaveBeenCalled();
  });

  it("does nothing until the receipt is completed", async () => {
    await learn({ processingStatus: "pending" });
    expect(saveOwnHistory).not.toHaveBeenCalled();
  });
});
