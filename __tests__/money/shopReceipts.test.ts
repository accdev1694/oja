import { dropOne, syncOne } from "../../convex/money/receipts";
import { ukDay } from "../../convex/lib/money/period";
import { recordTransactions } from "../../convex/money/record";
import { finishTrip } from "../../convex/shoppingLists/trip";
import { run } from "../mocks/moneyWorld";
import { settle, shopper, sum } from "./shopHelpers";

jest.mock("../../convex/lib/featureGating", () => ({ requireFeature: jest.fn(async () => ({ allowed: true })) }));

type Shop = Awaited<ReturnType<typeof shopper>>;

const typed = async (s: Shop, pence: number) => {
  await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: pence });
  await settle(s);
};
const onList = (s: Shop, total: number, listId: string = s.listId) =>
  s.w.ctx.db.insert("receipts", {
    userId: s.w.people.ann, listId, storeName: "Tesco", total, items: [], purchaseDate: Date.now(), processingStatus: "completed",
  });
const noList = (s: Shop, total: number) =>
  s.w.ctx.db.insert("receipts", { userId: s.w.people.ann, storeName: "Tesco", total, items: [], purchaseDate: Date.now(), processingStatus: "completed" });
const sync = (s: Shop, receiptId: string) => run(syncOne, s.w.ctx, { receiptId });

describe("a shop's receipts, counted exactly once", () => {
  it("gives the money back when a receipt that is not the linked one is hidden or deleted", async () => {
    const s = await shopper();
    await typed(s, 5000);
    const a = await onList(s, 25);
    const b = await onList(s, 40);
    await sync(s, a);
    await sync(s, b);
    expect(sum(s.entries())).toBe(6500);
    await s.w.ctx.db.patch(b, { isHidden: true });
    await run(dropOne, s.w.ctx, { receiptId: b, listId: s.listId });
    expect(sum(s.entries())).toBe(5000);
  });

  it("gives the money back when the receipt doc is already gone", async () => {
    const s = await shopper();
    await typed(s, 1000);
    const a = await onList(s, 25);
    const b = await onList(s, 40);
    await sync(s, a);
    await sync(s, b);
    await s.w.ctx.db.delete(b);
    await run(dropOne, s.w.ctx, { receiptId: b, listId: s.listId });
    expect(sum(s.entries())).toBe(2500);
  });

  it("keeps a receipt with no list that joined the shop when a list receipt arrives", async () => {
    const s = await shopper();
    await typed(s, 800);
    const b = await noList(s, 8.45);
    await sync(s, b);
    expect(sum(s.entries())).toBe(845);
    const a = await onList(s, 9);
    await sync(s, a);
    await sync(s, b);
    await sync(s, a);
    expect(s.entries()).toHaveLength(1);
    expect(sum(s.entries())).toBe(1745);
  });

  it("moves a receipt from one list's shop to another's without counting it in both", async () => {
    const s = await shopper();
    const other = await s.w.ctx.db.insert("shoppingLists", { userId: s.w.people.ann, name: "Other", status: "active", storeName: "Tesco", updatedAt: Date.now() });
    await typed(s, 800);
    await run(finishTrip, s.w.ctx, { id: other, tillPence: 3000 });
    await settle(s);
    const r = await onList(s, 20);
    await sync(s, r);
    expect(sum(s.entries())).toBe(2000 + 3000);
    await s.w.ctx.db.patch(r, { listId: other });
    await sync(s, r);
    const second = await onList(s, 15, other);
    await sync(s, second);
    expect(sum(s.entries())).toBe(800 + 3500);
  });

  it("does not count a receipt that is already on a bank line a second time", async () => {
    const s = await shopper();
    await typed(s, 800);
    await s.w.ctx.db.insert("moneyEntries", {
      spaceId: s.w.tables.moneySpaces[0]._id, addedBy: s.w.people.ann, day: ukDay(), direction: "out",
      pence: 1500, merchant: "Sainsburys", parts: [], source: "import", externalId: "bank-9", createdAt: 1, updatedAt: 1,
    });
    const r = await s.w.ctx.db.insert("receipts", { userId: s.w.people.ann, storeName: "Sainsburys", total: 15, items: [], purchaseDate: Date.now(), processingStatus: "completed" });
    await sync(s, r);
    await s.w.ctx.db.patch(r, { listId: s.listId });
    await sync(s, r);
    await sync(s, await onList(s, 2));
    expect(s.entries().filter((e) => e.receiptId === r)).toHaveLength(1);
    expect(sum(s.entries())).toBeLessThanOrEqual(1500 + 800 + 200);
  });

  it("keeps a receipt in the shop after its owner leaves the space", async () => {
    const s = await shopper();
    const space = s.w.tables.moneySpaces[0]._id;
    await s.w.ctx.db.insert("moneyMembers", { spaceId: space, userId: s.w.people.ben, takesReceipts: true, joinedAt: 1 });
    await typed(s, 800);
    const bens = await s.w.ctx.db.insert("receipts", { userId: s.w.people.ben, listId: s.listId, storeName: "Tesco", total: 30, items: [], purchaseDate: Date.now(), processingStatus: "completed" });
    await sync(s, bens);
    expect(sum(s.entries())).toBe(3000);
    const gone = s.w.tables.moneyMembers.find((m) => m.userId === s.w.people.ben)!;
    await s.w.ctx.db.delete(gone._id);
    await sync(s, await onList(s, 5));
    expect(sum(s.entries())).toBe(3500);
  });

  it("takes a receipt out when it goes back to pending or failed", async () => {
    const s = await shopper();
    await typed(s, 800);
    const a = await onList(s, 20);
    await sync(s, a);
    expect(sum(s.entries())).toBe(2000);
    await s.w.ctx.db.patch(a, { processingStatus: "failed" });
    await sync(s, a);
    expect(sum(s.entries())).toBe(800);
  });

  it("does not drop a typed total because another shop's receipt looks alike", async () => {
    const s = await shopper();
    const other = await s.w.ctx.db.insert("shoppingLists", { userId: s.w.people.ann, name: "Other", status: "active", storeName: "Tesco", updatedAt: Date.now() });
    await sync(s, await onList(s, 48, other));
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 5000 })) as { recorded: boolean; skipped?: string };
    await settle(s);
    expect(done.skipped).toBeUndefined();
    expect(sum(s.entries())).toBe(4800 + 5000);
  });

  it("joins a bank line to a typed shop when the figures differ a little", async () => {
    const s = await shopper();
    await typed(s, 800);
    const profile = s.w.tables.moneyProfiles[0];
    await recordTransactions(s.w.ctx as never, profile as never, [{ day: ukDay(), direction: "out", pence: 845, merchant: "TESCO STORES 2041", externalId: "bank-7" }] as never, "import", s.w.people.ann as never);
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 845, externalId: "bank-7", listId: s.listId });
    await sync(s, await onList(s, 8.45));
    expect(sum(s.entries())).toBe(845);
  });

  it("lets a shop go of a second receipt that is moved to another list", async () => {
    const s = await shopper();
    const other = await s.w.ctx.db.insert("shoppingLists", { userId: s.w.people.ann, name: "Other", status: "active", storeName: "Tesco", updatedAt: Date.now() });
    await typed(s, 1000);
    await run(finishTrip, s.w.ctx, { id: other, tillPence: 500 });
    await settle(s);
    const a = await onList(s, 30);
    const b = await onList(s, 20);
    await sync(s, a);
    await sync(s, b);
    expect(sum(s.entries())).toBe(5000 + 500);
    await s.w.ctx.db.patch(b, { listId: other });
    await run(dropOne, s.w.ctx, { receiptId: b, listId: s.listId, movedOn: true });
    await sync(s, b);
    expect(sum(s.entries())).toBe(3000 + 2000);
  });
});
