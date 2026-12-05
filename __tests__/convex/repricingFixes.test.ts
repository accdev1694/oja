/** Refinement, store switching and refresh must not replace better prices. */
import { getForRefine, applyRefinedPrice, refreshListPrices } from "../../convex/listItems/pricing";
import { estimateItemPrice, refineListItemPrice } from "../../convex/ai/pricing";
import { setStore } from "../../convex/shoppingLists/sharing";
import { storeSwitchMessage } from "../../lib/list/storeSwitchMessage";
import { makeCtx, type Handler, type Row } from "../mocks/priceCtx";

jest.mock("../../convex/_generated/server", () => ({
  mutation: (a: { handler: unknown }) => a.handler,
  query: (a: { handler: unknown }) => a.handler,
  internalMutation: (a: { handler: unknown }) => a.handler,
  internalQuery: (a: { handler: unknown }) => a.handler,
  action: (a: { handler: unknown; args: object }) => Object.assign(a.handler as object, { args: a.args }),
}));
jest.mock("../../convex/_generated/api", () => ({
  api: { ai: { estimateItemPrice: "estimate" } },
  internal: { listItems: { getForRefine: "get", applyRefinedPrice: "apply" } },
}));
jest.mock("../../convex/ai/shared", () => ({}));
jest.mock("../../convex/partners", () => ({
  getUserListPermissions: jest.fn().mockResolvedValue({ canEdit: true }),
}));

const users = [{ _id: "u1" }];
const rough = { _id: "i1", listId: "l1", name: "Milk", size: "2 pints", unit: "pint", priceSource: "ai", priceConfidence: 0.3, estimatedPrice: 1.15 };

describe("getForRefine", () => {
  const get = getForRefine as unknown as Handler;
  const run = (item: Row, currentPrices: Row[] = []) =>
    get(makeCtx({ users, currentPrices }, { i1: item, l1: { _id: "l1" } }).ctx, { itemId: "i1" });

  it("refines only rough keyword fallbacks", async () => {
    await expect(run({ ...rough, priceConfidence: 0.5 })).resolves.toBeNull();
    await expect(run({ ...rough, priceSource: "crowdsourced" })).resolves.toBeNull();
    await expect(run(rough)).resolves.toMatchObject({ size: "2 pints", unit: "pint", cachedPrice: undefined });
  });

  it("reuses a recent estimate only for the same size", async () => {
    const estimate = { unitPrice: 1.45, size: "2 pints", unit: "pint", updatedAt: Date.now() };
    await expect(run(rough, [estimate])).resolves.toMatchObject({ cachedPrice: 1.45 });
    await expect(run(rough, [{ ...estimate, size: "4 pints" }])).resolves.toMatchObject({ cachedPrice: undefined });
    await expect(run(rough, [{ ...estimate, updatedAt: 0 }])).resolves.toMatchObject({ cachedPrice: undefined });
  });

  it("saves a paid price under its real source, even when the figure is unchanged", async () => {
    const { ctx, patch } = makeCtx({}, { i1: rough });
    const apply = applyRefinedPrice as unknown as Handler;
    await expect(apply(ctx, { itemId: "i1", price: rough.estimatedPrice, size: "2 pints", priceSource: "personal" })).resolves.toBe(true);
    expect(patch).toHaveBeenCalledWith("i1", expect.objectContaining({ priceSource: "personal", priceConfidence: 0.8 }));
  });

  it("does not apply to a better price or a resized item", async () => {
    const apply = applyRefinedPrice as unknown as Handler;
    const attempt = (item: Row) => apply(makeCtx({}, { i1: item }).ctx, { itemId: "i1", price: 2, size: "2 pints" });
    await expect(attempt({ ...rough, priceConfidence: 0.8 })).resolves.toBe(false);
    await expect(attempt({ ...rough, size: "4 pints" })).resolves.toBe(false);
    await expect(attempt(rough)).resolves.toBe(true);
  });
});

describe("refineListItemPrice", () => {
  const refine = refineListItemPrice as unknown as Handler;
  const ctx = (item: Row, estimate: Row) => ({
    runQuery: jest.fn().mockResolvedValue(item),
    runAction: jest.fn().mockResolvedValue(estimate),
    runMutation: jest.fn().mockResolvedValue(true),
  });
  const item = { name: "Milk", size: "2 pints", unit: "pint" };

  it("asks for the item's size and rejects a price for another", async () => {
    const c = ctx(item, { estimatedPrice: 2.4, defaultSize: "4 pints" });
    await expect(refine(c, { itemId: "i1" })).resolves.toEqual({ updated: false });
    expect(c.runAction.mock.calls[0][1]).toMatchObject({ size: "2 pints", unit: "pint" });
    expect(c.runMutation).not.toHaveBeenCalled();
  });

  it("applies a price for the same size", async () => {
    const c = ctx(item, { estimatedPrice: 1.45, defaultSize: "2", defaultUnit: "pt" });
    await expect(refine(c, { itemId: "i1" })).resolves.toEqual({ updated: true, price: 1.45 });
  });

  it("makes no second AI call when one was just made", async () => {
    const c = ctx({ ...item, cachedPrice: 1.5 }, {});
    await expect(refine(c, { itemId: "i1" })).resolves.toEqual({ updated: true, price: 1.5 });
    expect(c.runAction).not.toHaveBeenCalled();
  });

  it("still accepts the userId older builds send", () => {
    expect(Object.keys((estimateItemPrice as unknown as { args: object }).args)).toContain("userId");
  });
});

const listItems = [
  { _id: "i1", name: "Milk", estimatedPrice: 2 },
  { _id: "i2", name: "Milk", estimatedPrice: 9, priceSource: "manual" },
  { _id: "i3", name: "Milk", estimatedPrice: 8, isChecked: true },
];
const currentPrices = [{ normalizedName: "milk", normalizedStoreId: "tesco", storeName: "Tesco", unitPrice: 1.1 }];

describe("header store switch", () => {
  it("reprices, keeps typed and bought prices, and records the segment", async () => {
    const list = { _id: "l1", status: "active", normalizedStoreId: "asda", storeSegments: [] };
    const { ctx, patch } = makeCtx({ users, listItems, currentPrices }, { l1: list });
    const res = await (setStore as unknown as Handler)(ctx, { id: "l1", normalizedStoreId: "tesco" });

    expect(res).toEqual({ storeName: "Tesco", repriced: { updated: 1, total: 3, withoutPriceData: 0, sizesChanged: 0 } });
    expect(patch.mock.calls.map((c) => c[0])).toEqual(["i1", "l1"]);
    expect(patch.mock.calls[0][1]).toMatchObject({ estimatedPrice: 1.1, priceSource: "crowdsourced" });
    expect(patch.mock.calls[1][1].storeSegments).toHaveLength(1);
  });

  it("keeps an item's size when the new store has nothing comparable", async () => {
    const list = { _id: "l1", status: "active", normalizedStoreId: "asda", storeSegments: [] };
    const sized = [{ _id: "i9", name: "Milk", size: "6 pints", unit: "pint", estimatedPrice: 2 }];
    const rows = [{ ...currentPrices[0], size: "1 pint", unit: "pint" }];
    const { ctx, patch } = makeCtx({ users, listItems: sized, currentPrices: rows }, { l1: list });
    const res = await (setStore as unknown as Handler)(ctx, { id: "l1", normalizedStoreId: "tesco" });
    expect(res).toMatchObject({ repriced: { updated: 0, withoutPriceData: 1, sizesChanged: 0 } });
    expect(patch.mock.calls.map((c) => c[0])).toEqual(["l1"]);
  });

  it("says how many prices changed, or that there is no data yet", () => {
    expect(storeSwitchMessage("Tesco", { updated: 2, total: 3, withoutPriceData: 1 }).body).toBe(
      "2 prices changed. No price data there yet for 1 item."
    );
    expect(storeSwitchMessage("Tesco", { updated: 0, total: 3, withoutPriceData: 3 }).title).toBe(
      "No price data for Tesco yet"
    );
    expect(storeSwitchMessage("Tesco", { updated: 0, total: 0, withoutPriceData: 0 }).body).toBe("No prices changed.");
  });
});

describe("refreshListPrices", () => {
  it("never overwrites a typed price", async () => {
    const priceHistory = [{ normalizedName: "milk", unitPrice: 1.3, purchaseDate: 1 }];
    const { ctx, patch } = makeCtx({ users, listItems: [listItems[1]], priceHistory }, { l1: { _id: "l1" } });
    const res = await (refreshListPrices as unknown as Handler)(ctx, { listId: "l1" });
    expect(res.updated).toBe(0);
    expect(patch).not.toHaveBeenCalled();
  });
});
