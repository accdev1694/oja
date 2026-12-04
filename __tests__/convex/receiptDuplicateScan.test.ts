import { alreadyScannedMessage, findSaved } from "../../convex/receipts/duplicates";

const DATE = Date.parse("2026-12-03");
type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };

function find(read: object, saved: { hidden?: boolean; owner?: string } = {}) {
  const record = { userId: "me", receiptId: "r1", imageHash: "old-photo", storeName: "Lidl", totalAmount: 13.9, receiptDate: DATE };
  const query = (table: string) => ({
    withIndex: (index: string, build: (q: unknown) => unknown) => {
      let hash: string | undefined;
      const q = { eq: (f: string, value: string) => { if (f === "imageHash") hash = value; return q; }, gte: () => q, lt: () => q };
      build(q);
      const rows = table === "users" ? [{ _id: "me" }] : hash && hash !== record.imageHash ? [] : [record];
      return { unique: async () => rows[0], first: async () => rows[0] ?? null, collect: async () => rows };
    },
  });
  const receipt = { userId: saved.owner ?? "me", storeName: "Lidl", total: 13.9, purchaseDate: DATE, isHidden: saved.hidden };
  const args = { clerkId: "c", imageHash: "new-photo", storeName: "LIDL", total: 13.9, purchaseDate: "2026-12-03", ...read };
  return (findSaved as unknown as Handler)._handler({ db: { query, get: async () => receipt } }, args);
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
});
