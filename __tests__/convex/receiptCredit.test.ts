import { validateReceiptData } from "../../convex/lib/receiptValidation";

const DATE = Date.now() - 24 * 60 * 60 * 1000;
const receipt = (id: string, total: number, earnedPoints = true, scannedTotal = total) => ({
  _id: id, total, scannedTotal, earnedPoints, storeName: "TESCO Express", purchaseDate: DATE, items: [],
});

// Each saved receipt also has the scan record written when it was first read
function validate(saved: ReturnType<typeof receipt>[], total: number) {
  const scans = saved.map((r) => ({ receiptId: r._id, storeName: r.storeName, receiptDate: r.purchaseDate, totalAmount: r.scannedTotal }));
  const query = (table: string) => {
    const rows = table === "receiptHashes" ? scans : saved;
    const chain = { filter: () => chain, order: () => chain, collect: async () => rows, take: async () => rows };
    return { withIndex: () => chain };
  };
  const ctx = { db: { query, get: async (id: string) => saved.find((r) => r._id === id) } };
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

  it("still recognises a receipt whose total was edited after it earned", async () => {
    const result = await validate([receipt("a", 9.01, true, 9)], 9);
    expect(result.flags).toEqual(["duplicate_receipt"]);
  });

  it("does not count refused photos towards the daily limit", async () => {
    expect((await validate([receipt("a", 5), receipt("b", 7, false)], 9)).isValid).toBe(true);
  });

  it.each([
    ["shop", { storeName: "Unknown Store" }],
    ["date", { purchaseDate: NaN }],
    ["total", { total: 0 }],
  ])("earns nothing when the %s could not be read", async (_field, missing) => {
    const ocr = { storeName: "Tesco", total: 9, purchaseDate: DATE, ...missing };
    const result = await validateReceiptData({} as never, "user" as never, "hash", ocr);
    expect(result.flags).toContain("unreadable");
  });
});
