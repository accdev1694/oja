import { compareReceipts } from "../../convex/lib/receiptMatch";
import { validateReceiptData } from "../../convex/lib/receiptValidation";
import { askOnce, retakeRejection } from "../../convex/receipts/retakes";
import { pricesCanBeShared } from "../../convex/receipts/trust";
import { upsertFromReceipt } from "../../convex/currentPrices/core";
import { savePriceHistoryFromReceipt } from "../../convex/priceHistory/core";

type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };
const first = { storeName: "Lidl", total: 3.5, purchaseDate: "2026-12-03", receiptNumber: "055263/01", purchaseTime: "10:07" };
const compare = (change: object) => compareReceipts(first, { ...first, ...change });

describe("matching receipts by their printed number", () => {
  it("lets two identical purchases through when their numbers and times differ", () => {
    expect(compare({ receiptNumber: "055301/02", purchaseTime: "15:40" })).toBe("different");
  });

  it("knows a receipt by its number on the same day", () => {
    expect(compare({})).toBe("same");
    expect(compare({ total: 8.5 })).toBe("same");
    expect(compare({ purchaseTime: "15:40" })).toBe("same");
    expect(compare({ total: 8.5, purchaseTime: undefined })).toBe("same");
  });

  it("allows a till that repeats a number, when time and total both differ", () => {
    expect(compare({ total: 8.5, purchaseTime: "15:40" })).toBe("different");
  });

  it("sees through a misread date only with the same time and total", () => {
    expect(compare({ purchaseDate: "2026-12-08" })).toBe("same");
    expect(compare({ purchaseDate: "" })).toBe("same");
    expect(compare({ purchaseDate: "2026-12-08", purchaseTime: "15:40" })).toBe("different");
    expect(compare({ purchaseDate: "2026-12-08", total: 8.5 })).toBe("different");
  });

  it("is doubtful when the numbers differ but the times do not", () => {
    expect(compare({ receiptNumber: "055268/01" })).toBe("possible");
    expect(compare({ receiptNumber: "055268/01", purchaseTime: undefined })).toBe("possible");
  });

  it("falls back to shop, day and total when a number is missing", () => {
    expect(compare({ receiptNumber: undefined })).toBe("same");
    expect(compare({ receiptNumber: undefined, purchaseTime: "15:40" })).toBe("different");
    expect(compare({ receiptNumber: undefined, total: 8.5 })).toBe("different");
    expect(compareReceipts({ ...first, receiptNumber: undefined }, first)).toBe("same");
    // A new numbered receipt is not refused because of an earlier one that had no number
    expect(compareReceipts({ ...first, receiptNumber: undefined }, { ...first, purchaseTime: "15:40" })).toBe("possible");
    expect(compare({ storeName: "Tesco" })).toBe("different");
  });
});

describe("points and the printed number", () => {
  const day = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const scan = { storeName: "Lidl", total: 3.5, purchaseDate: day.getTime(), receiptNumber: "055268/01", purchaseTime: "10:07", imageQuality: 90 };

  function validate(ocr: typeof scan | Omit<typeof scan, "receiptNumber">) {
    const earlier = { receiptId: "a", storeName: "Lidl", receiptDate: day.getTime(), totalAmount: 3.5, receiptNumber: "055263/01", purchaseTime: "10:07" };
    const query = (table: string) => ({
      withIndex: (index: string) => {
        // The earlier scan is only reachable through its printed number, as after a misread date
        const found = table === "receiptHashes" && index === "by_user_and_number";
        const rows = found ? [earlier] : table === "pointsTransactions" ? [{ receiptId: "a", createdAt: 0 }] : [];
        const chain = { order: () => chain, collect: async () => rows, take: async () => rows, first: async () => rows[0] ?? null };
        return chain;
      },
    });
    return validateReceiptData({ db: { query } } as never, "user" as never, "hash", { ...ocr, receiptId: "new" as never });
  }

  it("holds points when the number may have been misread", async () => {
    await expect(validate(scan)).resolves.toMatchObject({ isValid: false, flags: ["possible_duplicate"] });
  });

  it("gives none without a number", async () => {
    const { receiptNumber: _hidden, ...rest } = scan;
    await expect(validate(rest)).resolves.toMatchObject({ isValid: false, flags: ["unreadable"] });
  });
});

describe("a scan with no number or date", () => {
  function retakes() {
    let rows: { _id: number; total: number; createdAt: number }[] = [];
    let next = 0;
    const db = {
      query: (table: string) => ({ withIndex: () => ({ unique: async () => ({ _id: "me" }), collect: async () => (table === "receiptRetakes" ? [...rows] : []) }) }),
      insert: async (_table: string, row: { total: number; createdAt: number }) => { rows.push({ ...row, _id: next++ }); },
      delete: async (id: number) => { rows = rows.filter((row) => row._id !== id); },
    };
    const ask = (total: number) => (askOnce as unknown as Handler)._handler({ db }, { clerkId: "c", total });
    return { ask, age: (ms: number) => rows.forEach((row) => { row.createdAt -= ms; }) };
  }

  it("is sent back once, then let through", async () => {
    const { ask } = retakes();
    await expect(ask(3.5)).resolves.toBe(true);
    await expect(ask(8)).resolves.toBe(true);
    await expect(ask(3.5)).resolves.toBe(false);
    await expect(ask(3.5)).resolves.toBe(true);
  });

  it("is asked again after an hour", async () => {
    const { ask, age } = retakes();
    await ask(3.5);
    age(2 * 60 * 60 * 1000);
    await expect(ask(3.5)).resolves.toBe(true);
  });

  it("says what is missing, and leaves a complete scan alone", async () => {
    const ctx = { runMutation: jest.fn(async () => true) };
    await expect(retakeRejection(ctx as never, { clerkId: "c", total: 1, purchaseDate: "2026-12-03" })).resolves.toContain("read the receipt number.");
    await expect(retakeRejection(ctx as never, { clerkId: "c", total: 1, purchaseDate: "", receiptNumber: "1" })).resolves.toContain("read the date.");
    ctx.runMutation.mockClear();
    await expect(retakeRejection(ctx as never, { clerkId: "c", total: 1, purchaseDate: "2026-12-03", receiptNumber: "1" })).resolves.toBeUndefined();
    expect(ctx.runMutation).not.toHaveBeenCalled();
  });
});

describe("shared price data", () => {
  it("is only taken from receipts read from a photo", () => {
    expect(pricesCanBeShared({ details: {} })).toBe(true);
    expect(pricesCanBeShared({})).toBe(false);
    expect(pricesCanBeShared({ details: {}, fraudFlags: ["duplicate_hash"] })).toBe(false);
    expect(pricesCanBeShared({ details: {}, fraudFlags: ["duplicate_receipt"] })).toBe(false);
    expect(pricesCanBeShared({ details: {}, fraudFlags: ["possible_duplicate"] })).toBe(false);
    expect(pricesCanBeShared({ details: {}, fraudFlags: ["rate_limited"] })).toBe(true);
  });

  it.each([
    ["current prices", upsertFromReceipt],
    ["price history", savePriceHistoryFromReceipt],
  ])("writes no %s for a receipt the server never read", async (_name, mutation) => {
    const receipt = { userId: "me", storeName: "Lidl", purchaseDate: 1, items: [{ name: "Milk", quantity: 1, unitPrice: 99, totalPrice: 99 }] };
    const insert = jest.fn();
    const db = { query: () => ({ withIndex: () => ({ unique: async () => ({ _id: "me" }), collect: async () => [] }) }), get: async () => receipt, insert };
    const ctx = { db, auth: { getUserIdentity: async () => ({ subject: "c" }) } };
    await (mutation as unknown as Handler)._handler(ctx, { receiptId: "r" });
    expect(insert).not.toHaveBeenCalled();
  });
});
