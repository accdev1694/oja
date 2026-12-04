import { validateReceiptData } from "../../convex/lib/receiptValidation";

const DATE = Date.now() - 24 * 60 * 60 * 1000;
const receipt = (id: string, total: number, earnedPoints = true) => ({
  _id: id, total, earnedPoints, storeName: "TESCO Express", purchaseDate: DATE, items: [],
});

function validate(saved: object[], total: number) {
  const chain = {
    filter: () => chain,
    order: () => chain,
    collect: async () => saved,
    take: async () => saved,
  };
  const ctx = { db: { query: () => ({ withIndex: () => chain }) } };
  return validateReceiptData(ctx as never, "user" as never, "hash", {
    receiptId: "new" as never, storeName: "Tesco", total, purchaseDate: DATE, imageQuality: 90,
  });
}

describe("receipt points rules", () => {
  it("lets the second receipt of the day earn and stops the third", async () => {
    const current = receipt("new", 9, false);
    expect((await validate([receipt("a", 5), current], 9)).isValid).toBe(true);
    const third = await validate([receipt("a", 5), receipt("b", 7), current], 9);
    expect(third.flags).toContain("rate_limited");
  });

  it("gives nothing for a new photo of a receipt that already earned", async () => {
    const result = await validate([receipt("a", 9), receipt("new", 9, false)], 9);
    expect(result).toMatchObject({ isValid: false, flags: ["duplicate_receipt"] });
  });

  it("still lets a receipt earn if the earlier copy never did", async () => {
    expect((await validate([receipt("a", 9, false)], 9)).isValid).toBe(true);
  });
});
