import { alreadyScannedMessage, findSaved } from "../../convex/receipts/duplicates";
import { checkDuplicate } from "../../convex/receipts/utils";

const DATE = Date.parse("2026-12-03");
type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };

function find(read: object, saved: { hidden?: boolean; owner?: string; unrecorded?: boolean } = {}) {
  const record = { userId: "me", receiptId: "r1", imageHash: "old-photo", storeName: "Lidl", totalAmount: 13.9, receiptDate: DATE };
  const receipt = { _id: "r1", userId: saved.owner ?? "me", imageHash: "old-photo", storeName: "Lidl", total: 13.9, purchaseDate: DATE, createdAt: 1, isHidden: saved.hidden };
  const query = (table: string) => ({
    withIndex: (_index: string, build: (q: unknown) => unknown) => {
      let hash: string | undefined;
      const q = { eq: (f: string, value: string) => { if (f === "imageHash") hash = value; return q; }, gte: () => q, lt: () => q };
      build(q);
      const all = table === "users" ? [{ _id: "me" }] : table === "receipts" ? [receipt] : saved.unrecorded ? [] : [record];
      // Only the user's own receipts are in the by_user_date range
      const rows = (hash && hash !== "old-photo" ? [] : all).filter((row) => table !== "receipts" || hash || receipt.userId === "me");
      const chain = { unique: async () => rows[0], first: async () => rows[0] ?? null, collect: async () => rows, order: () => chain, take: async () => rows };
      return chain;
    },
  });
  const args = { clerkId: "c", imageHash: "new-photo", storeName: "LIDL", total: 13.9, purchaseDate: "2026-12-03", ...read };
  return (findSaved as unknown as Handler)._handler({ db: { query, get: async () => receipt } }, args);
}

function confirmCheck(others: object[]) {
  const current = { _id: "r2", userId: "me", createdAt: 5, details: { receiptNumber: "2", purchaseTime: "15:00" } };
  const chain = { unique: async () => ({ _id: "me" }), collect: async () => others, order: () => chain, take: async () => others };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "c" }) },
    db: { query: () => ({ withIndex: () => chain }), get: async () => current },
  };
  return (checkDuplicate as unknown as Handler)._handler(ctx, { receiptId: "r2", storeName: "Lidl", total: 3.5, purchaseDate: DATE });
}

describe("a receipt that is already saved", () => {
  it("is recognised from a new photo and from the same photo", async () => {
    await expect(find({})).resolves.toMatchObject({ total: 13.9 });
    await expect(find({ imageHash: "old-photo", storeName: "Unknown Store", purchaseDate: "" })).resolves.toMatchObject({ total: 13.9 });
  });

  it("can be scanned again once deleted, and never matches another user's", async () => {
    await expect(find({}, { hidden: true })).resolves.toBeNull();
    await expect(find({}, { owner: "someone-else" })).resolves.toBeNull();
  });

  it("lets a different receipt through", async () => {
    await expect(find({ total: 8.5 })).resolves.toBeNull();
    await expect(find({ purchaseDate: "" })).resolves.toBeNull();
  });

  it("says which receipt it means", () => {
    expect(alreadyScannedMessage({ storeName: "Lidl", total: 13.9, purchaseDate: DATE })).toBe(
      "You've already scanned this receipt (Lidl, £13.90, 3 December 2026)."
    );
  });

  it("is still recognised when saved again after a delete, with no scan record", async () => {
    await expect(find({ imageHash: "old-photo" }, { unrecorded: true })).resolves.toMatchObject({ total: 13.9 });
    await expect(find({}, { unrecorded: true })).resolves.toMatchObject({ total: 13.9 });
  });
});

describe("the confirm screen's duplicate warning", () => {
  const other = { _id: "r1", userId: "me", storeName: "Lidl", total: 3.5, purchaseDate: DATE, createdAt: 1 };

  it("ignores deleted receipts and separate purchases", async () => {
    await expect(confirmCheck([{ ...other, isHidden: true }])).resolves.toMatchObject({ isDuplicate: false });
    await expect(confirmCheck([{ ...other, details: { receiptNumber: "1", purchaseTime: "10:00" } }])).resolves.toMatchObject({ isDuplicate: false });
  });

  it("warns about an earlier copy only", async () => {
    await expect(confirmCheck([other])).resolves.toMatchObject({ isDuplicate: true });
    await expect(confirmCheck([{ ...other, createdAt: 9 }])).resolves.toMatchObject({ isDuplicate: false });
  });
});

describe("a misread date", () => {
  it("is caught by looking the printed number up on other dates", async () => {
    const looked: [string, unknown][] = [];
    const record = { userId: "me", receiptId: "r1", storeName: "Lidl", totalAmount: 13.9, receiptDate: DATE, receiptNumber: "055263/01", purchaseTime: "10:07" };
    const receipt = { _id: "r1", userId: "me", storeName: "Lidl", total: 13.9, purchaseDate: DATE };
    const query = (table: string) => ({
      withIndex: (index: string, build?: (q: unknown) => unknown) => {
        const q = { eq: (f: string, value: unknown) => { if (table === "receiptHashes") looked.push([f, value]); return q; }, gte: () => q, lt: () => q };
        build?.(q);
        const rows = index === "by_user_and_number" ? [record] : [];
        return { unique: async () => ({ _id: "me" }), collect: async () => rows, take: async () => rows };
      },
    });
    const args = { clerkId: "c", imageHash: "new", storeName: "Lidl", total: 13.9, purchaseDate: "2026-12-08", receiptNumber: "055263/01", purchaseTime: "10:07" };
    const found = await (findSaved as unknown as Handler)._handler({ db: { query, get: async () => receipt } }, args);
    expect(found).toMatchObject({ total: 13.9 });
    expect(looked).toContainEqual(["numberKey", "05526301"]);
    expect(looked).toContainEqual(["userId", "me"]);
  });
});
