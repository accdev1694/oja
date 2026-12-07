/** The order every price follows: this shop's receipt, any receipt, then an estimate. */
import { canTakeLine, preferReceipt, receiptPrice } from "../../convex/lib/receiptPrice";
import type { QueryCtx } from "../../convex/_generated/server";
import type { Id } from "../../convex/_generated/dataModel";

const DAY = 86_400_000;
const me = "me" as Id<"users">;

type Row = Record<string, unknown>;

const shared = (storeName: string, unitPrice: number, extra: Row = {}): Row => ({
  storeName,
  normalizedStoreId: storeName.toLowerCase(),
  unitPrice,
  reportCount: 1,
  region: "LS",
  lastSeenDate: Date.now() - 10 * DAY,
  ...extra,
});

const own = (storeName: string, unitPrice: number, extra: Row = {}): Row => ({
  storeName,
  normalizedStoreId: storeName.toLowerCase(),
  unitPrice,
  purchaseDate: Date.now() - 1000,
  ...extra,
});

function ctxOf(current: Row[], history: Row[] = []) {
  return {
    db: {
      get: async () => ({ postcodePrefix: "SE" }),
      query: (table: string) => ({
        withIndex: () => ({ collect: async () => (table === "currentPrices" ? current : history) }),
      }),
    },
  } as unknown as QueryCtx;
}

const eggs = { name: "Eggs", store: "tesco", userId: me };

describe("receipt price order", () => {
  it("takes another shop's receipt when this shop has none", async () => {
    const found = await receiptPrice(ctxOf([shared("Lidl", 1.89)]), eggs);
    expect(found).toMatchObject({ price: 1.89, source: "crowdsourced", atShop: false });
  });

  it("takes this shop's receipt over a newer one of your own from elsewhere", async () => {
    const found = await receiptPrice(ctxOf([shared("Tesco", 2.1)], [own("Lidl", 1.5)]), eggs);
    expect(found).toMatchObject({ price: 2.1, atShop: true });
  });

  it("takes your own receipt from this shop over another shop's", async () => {
    const found = await receiptPrice(ctxOf([shared("Lidl", 1.89)], [own("Tesco", 2.2)]), eggs);
    expect(found).toMatchObject({ price: 2.2, source: "personal", atShop: true });
  });

  it("counts a line with no size, and never another size", async () => {
    const sized = { ...eggs, size: "12 pack", unit: "pack" };
    const unsized = await receiptPrice(ctxOf([shared("Lidl", 1.89)]), sized);
    expect(unsized?.price).toBe(1.89);
    const six = await receiptPrice(ctxOf([shared("Tesco", 1.1, { size: "6 pack", unit: "pack" })]), sized);
    expect(six).toBeNull();
  });

  it("ignores rows nobody paid", async () => {
    await expect(receiptPrice(ctxOf([shared("AI Estimate", 3, { reportCount: 0 })]), eggs)).resolves.toBeNull();
  });

  it("replaces an estimate but never a typed price", async () => {
    const ctx = ctxOf([shared("Lidl", 1.89)]);
    await expect(preferReceipt(ctx, { price: 3, source: "ai" }, eggs)).resolves.toMatchObject({ price: 1.89, source: "crowdsourced" });
    await expect(preferReceipt(ctx, { price: 3, source: "manual" }, eggs)).resolves.toEqual({ price: 3, source: "manual" });
  });

  it("keeps a receipt price already held unless this shop has its own", async () => {
    const held = { price: 2.5, source: "personal" as const };
    await expect(preferReceipt(ctxOf([shared("Lidl", 1.89)]), held, eggs)).resolves.toEqual(held);
    await expect(preferReceipt(ctxOf([shared("Tesco", 2.1)]), held, eggs)).resolves.toMatchObject({ price: 2.1 });
  });
});

describe("repricing from a scanned line", () => {
  const item = { size: "2 pints", unit: "pint", priceSource: "ai" };

  it("never replaces a typed price", () => {
    expect(canTakeLine({ ...item, priceSource: "manual" }, {})).toBe(false);
    expect(canTakeLine({ ...item, priceOverride: true }, {})).toBe(false);
  });

  it("takes the same or an unprinted size, never another", () => {
    expect(canTakeLine(item, { size: "2 pints", unit: "pints" })).toBe(true);
    expect(canTakeLine(item, {})).toBe(true);
    expect(canTakeLine(item, { size: "4 pints", unit: "pint" })).toBe(false);
  });
});
