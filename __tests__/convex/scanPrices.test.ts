import { find } from "../../convex/lib/knownPrice";
import { enrichGlobalFromProductScan } from "../../convex/lib/globalEnrichment";
import { confirmMatch } from "../../convex/itemMatching/mutations";
import { addBatchFromScan } from "../../convex/pantry/scan";
import { makeCtx, type Handler } from "../mocks/priceCtx";

jest.mock("../../convex/_generated/server", () => ({
  mutation: (a: { handler: unknown }) => a.handler,
  query: (a: { handler: unknown }) => a.handler,
  internalMutation: (a: { handler: unknown }) => a.handler,
  internalQuery: (a: { handler: unknown }) => a.handler,
}));
jest.mock("../../convex/_generated/api", () => ({ api: {}, internal: { insights: {} } }));

type Run = (ctx: unknown, args: object) => Promise<unknown>;

const row = { itemName: "Heinz Baked Beans", size: "415g", unit: "g", unitPrice: 1.4, purchaseDate: 2, lastSeenDate: 2, reportCount: 1 };
const scan = { clerkId: "c", name: "Baked Beans Heinz", brand: "Heinz", size: "415g" };

function lookup(own: object[], shared: object[], change: object = {}) {
  const asked: [string, string, unknown][] = [];
  const query = (table: string) => ({
    withIndex: (index: string, build: (q: unknown) => unknown) => {
      const q = { eq: (_field: string, value: unknown) => { asked.push([table, index, value]); return q; } };
      build(q);
      const rows = table === "priceHistory" ? own : table === "currentPrices" ? shared : [{ _id: "me" }];
      const chain = { unique: async () => rows[0], order: () => chain, take: async () => rows };
      return chain;
    },
  });
  const price = (find as unknown as Run)({ db: { query } }, { ...scan, ...change }) as Promise<{ price: number; source: string } | null>;
  return Object.assign(price, { asked });
}

describe("the price offered on a product scan", () => {
  it("is what the user last paid", async () => {
    await expect(lookup([{ ...row, unitPrice: 1.6, purchaseDate: 1 }, row], [{ ...row, unitPrice: 5 }])).resolves.toEqual({ price: 1.4, source: "personal" });
  });

  it("otherwise comes from another receipt, never from an estimate", async () => {
    await expect(lookup([], [{ ...row, unitPrice: 9.99, reportCount: 0 }, { ...row, unitPrice: 1.5 }])).resolves.toEqual({ price: 1.5, source: "crowdsourced" });
    await expect(lookup([], [{ ...row, unitPrice: 9.99, reportCount: 0 }])).resolves.toBeNull();
  });

  it("reads only this user's history, and the shared name", async () => {
    const looked = lookup([], []);
    await looked;
    expect(looked.asked).toContainEqual(["priceHistory", "by_user", "me"]);
    expect(looked.asked).toContainEqual(["currentPrices", "by_item", "baked beans heinz"]);
    expect(looked.asked).toContainEqual(["currentPrices", "by_item", "heinz baked beans"]);
  });

  it.each([
    ["another brand's or own-label line", { itemName: "Baked Beans" }],
    ["a longer product name", { itemName: "Heinz Baked Beans Sausages" }],
    ["another size", { size: "200g" }],
    ["a multipack of the same product", { itemName: "Heinz Baked Beans 4pk" }],
    ["a 6 pack of the same product", { itemName: "Heinz Baked Beans 6 Pack" }],
    ["a line whose name states another size", { itemName: "Heinz Baked Beans 200g" }],
  ])("is not borrowed from %s", async (_case, change) => {
    await expect(lookup([{ ...row, ...change }], [])).resolves.toBeNull();
  });

  it("is found on a receipt line that leads with the size", async () => {
    await expect(lookup([{ ...row, itemName: "415g Heinz Baked Beans" }], [])).resolves.toMatchObject({ price: 1.4 });
  });

  it("looks for shared rows whose name carries the size", async () => {
    const looked = lookup([], []);
    await looked;
    for (const key of ["415g heinz baked beans", "heinz baked beans 415g"]) expect(looked.asked).toContainEqual(["currentPrices", "by_item", key]);
  });

  it("is taken from a receipt line that printed no size", async () => {
    await expect(lookup([{ ...row, size: undefined, unit: undefined }], [])).resolves.toMatchObject({ price: 1.4 });
  });

  it("does not borrow a sized line when the scan shows no size", async () => {
    await expect(lookup([row], [], { size: undefined })).resolves.toBeNull();
  });
});

describe("saving a scanned product", () => {
  it("adds it to the shared catalogue without its price", async () => {
    const written: [string, Record<string, unknown>][] = [];
    const db = {
      query: () => ({ withIndex: () => ({ collect: async () => [], first: async () => null }) }),
      insert: async (table: string, value: Record<string, unknown>) => { written.push([table, value]); return "id"; },
      patch: jest.fn(),
    };
    const item = { name: "Sketch Marker Set", category: "Household", size: "12 pack", unit: "pack", estimatedPrice: 9.99, confidence: 95 };
    await enrichGlobalFromProductScan({ db } as never, item, "u1" as never);
    expect(written.map(([table]) => table)).toEqual(["itemVariants"]);
    expect(written[0][1].estimatedPrice).toBeUndefined();
  });

  it("keeps the price out of an existing catalogue entry too", async () => {
    const variant = { _id: "v1", baseItem: "sketch marker set", variantName: "Sketch Marker Set 12 pack", size: "12 pack" };
    const patch = jest.fn();
    const db = { query: () => ({ withIndex: () => ({ collect: async () => [variant], first: async () => null }) }), insert: jest.fn(), patch };
    const item = { name: "Sketch Marker Set", category: "Household", size: "12 pack", unit: "pack", estimatedPrice: 9.99, confidence: 95 };
    await enrichGlobalFromProductScan({ db } as never, item, "u1" as never);
    expect(patch).toHaveBeenCalledWith("v1", expect.not.objectContaining({ estimatedPrice: 9.99 }));
    expect(db.insert).not.toHaveBeenCalled();
  });

  // The pantry fields written when a scanned product is already in the pantry
  const restock = async (priceSource: string, scanned?: string) => {
    const pantry = { _id: "p1", userId: "u1", name: "Sketch Marker Set", defaultSize: "12 pack", defaultUnit: "pack", status: "active", lastPrice: 2.99, priceSource };
    const made = makeCtx({ users: [{ _id: "u1", clerkId: "c1" }], pantryItems: [pantry] });
    const ctx = { ...made.ctx, runMutation: jest.fn(), runQuery: jest.fn() };
    await (addBatchFromScan as unknown as Handler)(ctx, { items: [{ name: "Sketch Marker Set", category: "Household", size: "12 pack", unit: "pack", estimatedPrice: 9.99, priceSource: scanned }] });
    return made.patch.mock.calls.find(([id]) => id === "p1")?.[1];
  };

  it.each(["receipt", "personal", "user", "manual", "crowdsourced"])("never replaces a %s price in the pantry", async (source) => {
    const written = await restock(source);
    expect(written).toMatchObject({ stockLevel: "stocked" });
    expect(written).not.toHaveProperty("lastPrice");
  });

  it("labels its price as an estimate", async () => {
    await expect(restock("ai_estimate")).resolves.toMatchObject({ lastPrice: 9.99, priceSource: "ai_estimate" });
  });

  it("keeps the source of a price from a receipt", async () => {
    await expect(restock("ai_estimate", "personal")).resolves.toMatchObject({ lastPrice: 9.99, priceSource: "personal" });
  });

  it("lets a typed price replace a real one, but not another shopper's", async () => {
    await expect(restock("receipt", "manual")).resolves.toMatchObject({ lastPrice: 9.99, priceSource: "user" });
    await expect(restock("receipt", "crowdsourced")).resolves.not.toHaveProperty("lastPrice");
  });
});

describe("a receipt match confirmed for a pantry item", () => {
  it("labels the price as paid, so a later scan guess cannot replace it", async () => {
    const pending = { userId: "u1", receiptId: "r1", receiptItemName: "Marker Set", receiptItemPrice: 1.55, status: "pending" };
    const made = makeCtx({ users: [{ _id: "u1", clerkId: "c1" }] }, { m1: pending, r1: { items: [] }, p1: { lastPrice: 1.2, priceSource: "ai_estimate" } });
    const db = { ...made.ctx.db, normalizeId: (_table: string, id: string) => id, query: (table: string) => made.ctx.db.query(table) };
    await (confirmMatch as unknown as Handler)({ ...made.ctx, db }, { pendingMatchId: "m1", matchType: "pantry_item", itemId: "p1", canonicalName: "Marker Set" });
    expect(made.patch).toHaveBeenCalledWith("p1", expect.objectContaining({ lastPrice: 1.55, priceSource: "receipt" }));
  });
});

describe("a receipt match already answered", () => {
  it("changes nothing when sent again", async () => {
    const made = makeCtx({ users: [{ _id: "u1", clerkId: "c1" }] }, { m1: { userId: "u1", receiptId: "r1", status: "confirmed" } });
    await (confirmMatch as unknown as Handler)(made.ctx, { pendingMatchId: "m1", matchType: "new_item", canonicalName: "Anything" });
    expect(made.patch).not.toHaveBeenCalled();
    expect(made.inserts).toHaveLength(0);
  });
});
