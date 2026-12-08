/** Every unlabelled or estimated price must reach listItems as "ai". */
import { create, update } from "../../convex/listItems/core";
import { switchStore } from "../../convex/shoppingLists/misc";
import { applyRefinedPrice } from "../../convex/listItems/pricing";

jest.mock("../../convex/_generated/server", () => ({
  mutation: (a: { handler: unknown }) => a.handler,
  query: (a: { handler: unknown }) => a.handler,
  internalMutation: (a: { handler: unknown }) => a.handler,
  internalQuery: (a: { handler: unknown }) => a.handler,
}));
jest.mock("../../convex/_generated/api", () => ({ api: {}, internal: {} }));
jest.mock("../../convex/partners", () => ({
  getUserListPermissions: jest.fn().mockResolvedValue({ canEdit: true }),
}));
jest.mock("../../convex/lib/rateLimit", () => ({
  checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
}));

type Row = Record<string, unknown>;
type Handler = (ctx: unknown, args: Row) => Promise<Row>;

function makeCtx(tables: Record<string, Row[]>, docs: Record<string, Row> = {}) {
  const inserts: Row[] = [];
  const db = {
    get: async (id: string) => docs[id] ?? null,
    patch: jest.fn(),
    insert: async (_t: string, row: Row) => {
      inserts.push(row);
      return "new_id";
    },
    query: (table: string) => {
      const rows = tables[table] ?? [];
      const b = {
        withIndex: () => b,
        collect: async () => rows,
        unique: async () => rows[0] ?? null,
        first: async () => rows[0] ?? null,
      };
      return b;
    },
  };
  const ctx = { auth: { getUserIdentity: async () => ({ subject: "c1" }) }, db };
  return { ctx, inserts };
}

const users = [{ _id: "u1" }];
const add = create as unknown as Handler;
const base = { listId: "l1", quantity: 1 };

describe("listItems.create price provenance", () => {
  it("marks an unlabelled client price as ai", async () => {
    const { ctx, inserts } = makeCtx({ users });
    await add(ctx, { ...base, name: "Hummus", estimatedPrice: 1.4 });
    expect(inserts[0].priceSource).toBe("ai");
  });

  it("keeps a typed price as manual", async () => {
    const { ctx, inserts } = makeCtx({ users });
    await add(ctx, { ...base, name: "Hummus", estimatedPrice: 1.4, priceSource: "manual" });
    expect(inserts[0].priceSource).toBe("manual");
  });

  it("uses a keyword estimate and category for unknown items", async () => {
    const { ctx, inserts } = makeCtx({ users });
    await add(ctx, { ...base, name: "salmon fillets", category: "Uncategorized" });
    expect(inserts[0]).toMatchObject({
      estimatedPrice: 4.5,
      priceSource: "ai",
      category: "Meat & Seafood",
    });
  });

  it.each([
    ["receipt", "personal"],
    ["ai_estimate", "ai"],
  ])("maps a %s pantry price to %s", async (pantrySource, expected) => {
    const pantryItems = [{ _id: "p1", name: "Hummus", status: "active", lastPrice: 2, priceSource: pantrySource }];
    const { ctx, inserts } = makeCtx({ users, pantryItems });
    await add(ctx, { ...base, name: "Hummus" });
    expect(inserts[0].priceSource).toBe(expected);
  });

  it("does not match Whole Milk pantry data for oat milk", async () => {
    const pantryItems = [{ _id: "p1", name: "Whole Milk", status: "active", lastPrice: 9, priceSource: "receipt" }];
    const { ctx, inserts } = makeCtx({ users, pantryItems });
    await add(ctx, { ...base, name: "oat milk" });
    expect(inserts[0].pantryItemId).toBeUndefined();
    expect(inserts[0].estimatedPrice).toBe(1.6);
  });
});

describe("switchStore result", () => {
  it("reports how many prices changed and how many had no data", async () => {
    const { ctx } = makeCtx(
      {
        users,
        listItems: [
          { _id: "i1", name: "Milk", estimatedPrice: 2 },
          { _id: "i2", name: "Eggs", estimatedPrice: 2 },
        ],
      },
      { l1: { _id: "l1", status: "active", normalizedStoreId: "asda" } }
    );
    const res = await (switchStore as unknown as Handler)(ctx, { listId: "l1", newStore: "tesco" });
    expect(res).toEqual({ success: true, updated: 0, total: 2, withoutPriceData: 2, sizesChanged: 0 });
  });
});

describe("applyRefinedPrice", () => {
  const apply = applyRefinedPrice as unknown as Handler;
  const item = { _id: "i1", listId: "l1", estimatedPrice: 1.5, priceSource: "ai" };

  it("replaces a rough estimate", async () => {
    const { ctx } = makeCtx({}, { i1: item });
    await expect(apply(ctx, { itemId: "i1", price: 4.2 })).resolves.toBe(true);
  });

  it("never overwrites a typed or ticked-off price", async () => {
    for (const change of [{ priceSource: "manual" }, { priceOverride: true }, { isChecked: true }]) {
      const { ctx } = makeCtx({}, { i1: { ...item, ...change } });
      await expect(apply(ctx, { itemId: "i1", price: 4.2 })).resolves.toBe(false);
    }
  });
});

describe("listItems.update price provenance", () => {
  const item = { _id: "i1", listId: "l1", name: "Milk", estimatedPrice: 1, priceSource: "ai" };
  const change = update as unknown as Handler;

  it("keeps a looked-up price's real source, not typed", async () => {
    const { ctx } = makeCtx({ users }, { i1: item });
    await change(ctx, { id: "i1", estimatedPrice: 1.5, priceSource: "personal" });
    const patched = (ctx.db.patch as jest.Mock).mock.calls[0][1];
    expect(patched).toMatchObject({ estimatedPrice: 1.5, priceSource: "personal" });
    expect(patched.priceOverride).toBeUndefined();
  });

  it("still marks a plain price change as typed", async () => {
    const { ctx } = makeCtx({ users }, { i1: item });
    await change(ctx, { id: "i1", estimatedPrice: 2 });
    expect((ctx.db.patch as jest.Mock).mock.calls[0][1]).toMatchObject({ priceOverride: true, priceSource: "manual" });
  });

  it("never replaces a typed price with a looked-up one", async () => {
    const { ctx } = makeCtx({ users }, { i1: { ...item, priceOverride: true, priceSource: "manual" } });
    await change(ctx, { id: "i1", estimatedPrice: 9, priceSource: "crowdsourced" });
    expect((ctx.db.patch as jest.Mock).mock.calls[0][1].estimatedPrice).toBeUndefined();
  });
});
