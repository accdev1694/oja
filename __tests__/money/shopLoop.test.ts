import { dropOne, syncOne } from "../../convex/money/receipts";
import { recordShop } from "../../convex/money/shop";
import { ukDay } from "../../convex/lib/money/period";
import { finishTrip } from "../../convex/shoppingLists/trip";
import { run } from "../mocks/moneyWorld";
import { partsOf, settle, shopper, sum } from "./shopHelpers";

jest.mock("../../convex/lib/featureGating", () => ({ requireFeature: jest.fn(async () => ({ allowed: true })) }));

describe("finishing a shop without a receipt", () => {
  it("records the till total once, split by what was ticked", async () => {
    const s = await shopper();
    const first = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(first.recorded).toBe(true);
    // The money is written after the shop is finished, in its own transaction
    expect(s.entries()).toHaveLength(0);
    await settle(s);
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 800, listId: s.listId, merchant: "Tesco" });
    expect(s.entries()[0].parts).toEqual(
      expect.arrayContaining([{ pocketId: s.pocket("groceries"), pence: 600 }, { pocketId: s.pocket("household"), pence: 200 }])
    );
    const again = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(again.recorded).toBe(false);
    expect(await settle(s)).toBe(0);
    expect(s.entries()).toHaveLength(1);
  });

  it("says whether this was the first finish, so the pantry is restocked once", async () => {
    const s = await shopper();
    const first = (await run(finishTrip, s.w.ctx, { id: s.listId })) as { alreadyFinished: boolean };
    const again = (await run(finishTrip, s.w.ctx, { id: s.listId })) as { alreadyFinished: boolean };
    expect(first.alreadyFinished).toBe(false);
    expect(again.alreadyFinished).toBe(true);
  });

  it("counts the same shop once when the same job runs twice", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    const [job] = s.w.queued;
    await run(recordShop, s.w.ctx, job.args);
    await run(recordShop, s.w.ctx, job.args);
    expect(s.entries()).toHaveLength(1);
  });

  it("joins the bank's line when it arrived first, instead of adding a second", async () => {
    const s = await shopper();
    await s.w.ctx.db.insert("moneyEntries", {
      spaceId: s.w.tables.moneySpaces[0]._id, addedBy: s.w.people.ann, day: ukDay(), direction: "out",
      pence: 800, merchant: "TESCO STORES 2041", parts: [], source: "import", externalId: "bank-1", createdAt: 1, updatedAt: 1,
    });
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(done.recorded).toBe(true);
    await settle(s);
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 800, listId: s.listId, externalId: "bank-1" });
    expect((s.entries()[0].parts as { pence: number }[]).reduce((n, p) => n + p.pence, 0)).toBe(800);
  });

  it("names the shop from where items were ticked when the list has no store", async () => {
    const s = await shopper();
    await s.w.ctx.db.patch(s.listId, { storeName: undefined });
    const milk = s.w.tables.listItems.find((i) => i.name === "Milk")!;
    await s.w.ctx.db.patch(milk._id, { purchasedAtStoreName: "Tesco" });
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    expect(s.entries()[0]).toMatchObject({ merchant: "Tesco" });
  });

  it("lets a partner finish a shared list but keeps strangers out", async () => {
    const s = await shopper();
    s.w.as("ben");
    await expect(run(finishTrip, s.w.ctx, { id: s.listId })).rejects.toThrow("Unauthorized");
    await s.w.ctx.db.insert("listPartners", { listId: s.listId, userId: s.w.people.ben, status: "accepted", role: "member", invitedBy: s.w.people.ann });
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId })) as { alreadyFinished: boolean };
    expect(done.alreadyFinished).toBe(false);
    const again = (await run(finishTrip, s.w.ctx, { id: s.listId })) as { alreadyFinished: boolean };
    expect(again.alreadyFinished).toBe(true);
    s.w.as("cat");
    await expect(run(finishTrip, s.w.ctx, { id: s.listId })).rejects.toThrow("Unauthorized");
  });

  it("does not let a money failure stop the shop from finishing", async () => {
    const s = await shopper();
    s.w.ctx.scheduler.runAfter = async () => { throw new Error("scheduler down"); };
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean; status: string };
    expect(done.status).toBe("completed");
    expect(done.recorded).toBe(false);
  });

  it("records nothing when no total was typed", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId });
    expect(s.entries()).toHaveLength(0);
  });

  it("gives way to the receipt scanned afterwards", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    const receiptId = await s.receipt(8.45);
    await run(syncOne, s.w.ctx, { receiptId });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 845, receiptId, source: "receipt" });
  });

  it("gives way to the same person's receipt scanned on its own, with no list", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    const receiptId = await s.w.ctx.db.insert("receipts", {
      userId: s.w.people.ann, storeName: "Tesco", total: 8.45, items: [], purchaseDate: Date.now(), processingStatus: "completed",
    });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 845, receiptId });
  });

  it("keeps the bank's figure when the receipt joins a banked shop", async () => {
    const s = await shopper();
    await s.w.ctx.db.insert("moneyEntries", {
      spaceId: s.w.tables.moneySpaces[0]._id, addedBy: s.w.people.ann, day: ukDay(), direction: "out",
      pence: 800, merchant: "TESCO STORES 2041", parts: [], source: "import", externalId: "bank-1", createdAt: 1, updatedAt: 1,
    });
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    await run(syncOne, s.w.ctx, { receiptId: await s.receipt(8.45) });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 800, externalId: "bank-1" });
    expect((s.entries()[0].parts as { pence: number }[]).reduce((n, p) => n + p.pence, 0)).toBe(800);
  });

  it("does not add a typed total over the list's own receipt", async () => {
    const s = await shopper();
    await run(syncOne, s.w.ctx, { receiptId: await s.receipt(8.45) });
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean };
    expect(done.recorded).toBe(false);
    expect(await settle(s)).toBe(0);
    expect(s.entries()).toHaveLength(1);
  });
});

describe("receipts and typed totals that overlap", () => {
  const noList = (s: Awaited<ReturnType<typeof shopper>>, total: number) =>
    s.w.ctx.db.insert("receipts", { userId: s.w.people.ann, storeName: "Tesco", total, items: [], purchaseDate: Date.now(), processingStatus: "completed" });

  it("does not let a small receipt with no list swallow a bigger typed total", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 8000 });
    await settle(s);
    const small = await noList(s, 3);
    await run(syncOne, s.w.ctx, { receiptId: small });
    await run(syncOne, s.w.ctx, { receiptId: small });
    expect(s.entries()).toHaveLength(2);
    expect(sum(s.entries())).toBe(8300);
  });

  it("counts a banked shop once when a receipt with no list arrives", async () => {
    const s = await shopper();
    await s.w.ctx.db.insert("moneyEntries", {
      spaceId: s.w.tables.moneySpaces[0]._id, addedBy: s.w.people.ann, day: ukDay(), direction: "out",
      pence: 800, merchant: "TESCO STORES 2041", parts: [], source: "import", externalId: "bank-1", createdAt: 1, updatedAt: 1,
    });
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    const receiptId = await noList(s, 8.45);
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 800, externalId: "bank-1", receiptId });
    expect(sum(partsOf(s.entries()[0]))).toBe(800);
  });

  it("leaves another member's bank line alone", async () => {
    const s = await shopper();
    await s.w.ctx.db.insert("moneyEntries", {
      spaceId: s.w.tables.moneySpaces[0]._id, addedBy: s.w.people.ben, day: ukDay(), direction: "out",
      pence: 800, merchant: "TESCO STORES 2041", parts: [], source: "import", externalId: "ben-1", createdAt: 1, updatedAt: 1,
    });
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    expect(s.entries()).toHaveLength(2);
    expect(s.entries().find((e) => e.externalId === "ben-1")).not.toHaveProperty("listId");
  });

  it("keeps the typed total when the receipt that replaced it is deleted", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    const receiptId = await s.receipt(8.45);
    await run(syncOne, s.w.ctx, { receiptId });
    await run(dropOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ source: "manual", listId: s.listId, pence: 800 });
    expect(s.entries()[0].receiptId).toBeUndefined();
  });

  it("keeps the typed figure when one receipt covers only part of it (two shops, one receipt)", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 5000 });
    await settle(s);
    const first = await s.receipt(25);
    await run(syncOne, s.w.ctx, { receiptId: first });
    await run(syncOne, s.w.ctx, { receiptId: first });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 5000, receiptId: first });
    expect(sum(partsOf(s.entries()[0]))).toBe(5000);
    // The second shop's receipt fits inside what was typed: no money is added
    const second = await s.receipt(25);
    await run(syncOne, s.w.ctx, { receiptId: second });
    await run(syncOne, s.w.ctx, { receiptId: second });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 5000, receiptId: first });
  });

  it("raises the shop to what its receipts add up to when that is more than was typed, in any order", async () => {
    const orders = [[25, 40], [40, 25]];
    for (const order of orders) {
      const s = await shopper();
      await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 5000 });
      await settle(s);
      const ids: string[] = [];
      for (const amount of order) { const id = await s.receipt(amount); ids.push(id); await run(syncOne, s.w.ctx, { receiptId: id }); }
      expect(s.entries()).toHaveLength(1);
      expect(s.entries()[0].pence).toBe(6500);
      // Syncing any of them again changes nothing
      for (const id of ids) await run(syncOne, s.w.ctx, { receiptId: id });
      expect(s.entries()[0].pence).toBe(6500);
      expect(sum(partsOf(s.entries()[0]))).toBe(6500);
    }
  });

  it("does not lose a second receipt when the first receipt set the figure", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    await run(syncOne, s.w.ctx, { receiptId: await s.receipt(100) });
    await run(syncOne, s.w.ctx, { receiptId: await s.receipt(9.99) });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0].pence).toBe(10999);
  });

  it("follows a receipt correction down to the typed figure, and gives it back on delete", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    const receiptId = await s.receipt(84.5);
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()[0].pence).toBe(8450);
    await s.w.ctx.db.patch(receiptId, { total: 8.45 });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()[0].pence).toBe(845);
    await run(dropOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 800, source: "manual" });
    expect(sum(partsOf(s.entries()[0]))).toBe(800);
  });

  it("does not count a receipt twice when it is linked to a list afterwards", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 5000 });
    await settle(s);
    const receiptId = await noList(s, 25);
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(2);
    await s.w.ctx.db.patch(receiptId, { listId: s.listId });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 5000, receiptId });
  });

  it("finds the shop however long before it was finished the receipt is dated", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    const receiptId = await s.w.ctx.db.insert("receipts", {
      userId: s.w.people.ann, listId: s.listId, storeName: "Tesco", total: 8.45, items: [], purchaseDate: Date.now() - 5 * 24 * 60 * 60 * 1000, processingStatus: "completed",
    });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 845, receiptId });
  });

  it("keeps the typed figure through deleting or editing a receipt that covered part of it", async () => {
    const s = await shopper();
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 5000 });
    await settle(s);
    const receiptId = await s.receipt(25);
    await run(syncOne, s.w.ctx, { receiptId });
    await s.w.ctx.db.patch(receiptId, { total: 30 });
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 5000, receiptId });
    await run(dropOne, s.w.ctx, { receiptId });
    expect(s.entries()).toHaveLength(1);
    expect(s.entries()[0]).toMatchObject({ pence: 5000 });
    expect(s.entries()[0].receiptId).toBeUndefined();
  });

  it("does not add a typed total over a receipt scanned on its own first", async () => {
    const s = await shopper();
    await run(syncOne, s.w.ctx, { receiptId: await noList(s, 8.45) });
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean; skipped?: string };
    expect(done).toMatchObject({ recorded: false, skipped: "duplicate" });
    expect(s.entries()).toHaveLength(1);
  });

  it("does not add a typed total over this list's receipt dated days before", async () => {
    const s = await shopper();
    const receiptId = await s.w.ctx.db.insert("receipts", {
      userId: s.w.people.ann, listId: s.listId, storeName: "Tesco", total: 8.45, items: [], purchaseDate: Date.now() - 10 * 24 * 60 * 60 * 1000, processingStatus: "completed",
    });
    await run(syncOne, s.w.ctx, { receiptId });
    const done = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 })) as { recorded: boolean; skipped?: string };
    expect(done).toMatchObject({ recorded: false, skipped: "duplicate" });
  });

  it("does not give a member's receipt to another member's typed total", async () => {
    const s = await shopper();
    const space = s.w.tables.moneySpaces[0]._id;
    const bens = await s.w.ctx.db.insert("moneyEntries", {
      spaceId: space, addedBy: s.w.people.ben, day: ukDay(), direction: "out", pence: 800, merchant: "Tesco",
      parts: [{ pence: 800 }], source: "manual", listId: s.listId, createdAt: 1, updatedAt: 1,
    });
    await run(syncOne, s.w.ctx, { receiptId: await noList(s, 8.45) });
    expect(s.entries()).toHaveLength(2);
    expect(s.entries().find((e) => e._id === bens)?.receiptId).toBeUndefined();
  });

  it("picks the closest typed total when several could match", async () => {
    const s = await shopper();
    const space = s.w.tables.moneySpaces[0]._id;
    const typed = (pence: number) =>
      s.w.ctx.db.insert("moneyEntries", { spaceId: space, addedBy: s.w.people.ann, day: ukDay(), direction: "out", pence, merchant: "Tesco", parts: [{ pence }], source: "manual", listId: s.listId, createdAt: 1, updatedAt: 1 });
    await typed(1000);
    const near = await typed(860);
    const receiptId = await noList(s, 8.45);
    await run(syncOne, s.w.ctx, { receiptId });
    expect(s.entries().find((e) => e._id === near)).toMatchObject({ receiptId, pence: 860 });
    expect(s.entries().find((e) => e.pence === 1000)?.receiptId).toBeUndefined();
  });

  it("says why a typed total was left out", async () => {
    const s = await shopper();
    const bad = (await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: -5 })) as { recorded: boolean; skipped?: string };
    expect(bad).toMatchObject({ recorded: false, skipped: "invalid" });

    const t = await shopper();
    await run(syncOne, t.w.ctx, { receiptId: await t.receipt(8.45) });
    const dup = (await run(finishTrip, t.w.ctx, { id: t.listId, tillPence: 800 })) as { recorded: boolean; skipped?: string };
    expect(dup).toMatchObject({ recorded: false, skipped: "duplicate" });
  });

  it("names the shop from the list's store when nothing was ticked off anywhere", async () => {
    const s = await shopper();
    await s.w.ctx.db.patch(s.listId, { storeName: undefined, normalizedStoreId: "tesco" });
    await run(finishTrip, s.w.ctx, { id: s.listId, tillPence: 800 });
    await settle(s);
    expect(s.entries()[0]).toMatchObject({ merchant: "Tesco" });
  });
});
