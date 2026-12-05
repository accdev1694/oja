import { find } from "../../convex/lib/knownPrice";
import { enrichGlobalFromProductScan } from "../../convex/lib/globalEnrichment";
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

function lookup(own: object[], shared: object[]) {
  const query = (table: string) => ({
    withIndex: () => {
      const rows = table === "priceHistory" ? own : table === "currentPrices" ? shared : [{ _id: "me" }];
      const chain = { unique: async () => rows[0], order: () => chain, take: async () => rows };
      return chain;
    },
  });
  return (find as unknown as Run)({ db: { query } }, { clerkId: "c", name: "Sketch Marker Set", size: "12 pack" });
}

const row = { itemName: "Sketch Marker Set", size: "12 pack", unitPrice: 2.99, purchaseDate: 2, lastSeenDate: 2, reportCount: 1 };

describe("the price offered on a product scan", () => {
  it("is what the user last paid", async () => {
    await expect(lookup([{ ...row, unitPrice: 3.49, purchaseDate: 1 }, row], [{ ...row, unitPrice: 5 }])).resolves.toBe(2.99);
  });

  it("otherwise comes from another receipt, never from an estimate", async () => {
    await expect(lookup([], [{ ...row, unitPrice: 9.99, reportCount: 0 }, { ...row, unitPrice: 3.29 }])).resolves.toBe(3.29);
    await expect(lookup([], [{ ...row, unitPrice: 9.99, reportCount: 0 }])).resolves.toBeNull();
  });

  it("is not borrowed from another size or product", async () => {
    await expect(lookup([{ ...row, size: "35 pack" }, { ...row, itemName: "Colouring Book" }], [])).resolves.toBeNull();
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

  // The pantry fields written when a scanned product is already in the pantry
  const restock = async (priceSource: string) => {
    const pantry = { _id: "p1", userId: "u1", name: "Sketch Marker Set", defaultSize: "12 pack", defaultUnit: "pack", status: "active", lastPrice: 2.99, priceSource };
    const made = makeCtx({ users: [{ _id: "u1", clerkId: "c1" }], pantryItems: [pantry] });
    const ctx = { ...made.ctx, runMutation: jest.fn(), runQuery: jest.fn() };
    await (addBatchFromScan as unknown as Handler)(ctx, { items: [{ name: "Sketch Marker Set", category: "Household", size: "12 pack", unit: "pack", estimatedPrice: 9.99 }] });
    return made.patch.mock.calls.find(([id]) => id === "p1")?.[1];
  };

  it("never replaces a receipt price in the pantry", async () => {
    const written = await restock("receipt");
    expect(written).toMatchObject({ stockLevel: "stocked" });
    expect(written).not.toHaveProperty("lastPrice");
  });

  it("labels its price as an estimate", async () => {
    await expect(restock("ai_estimate")).resolves.toMatchObject({ lastPrice: 9.99, priceSource: "ai_estimate" });
  });
});
