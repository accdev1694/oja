import { adminEdit } from "../../convex/receipts/adminEdit";
import { sharedLines } from "../../convex/receipts/trust";
import { shareReceiptPrices } from "../../convex/receipts/share";
import { enrichGlobalFromReceipt } from "../../convex/lib/globalEnrichment";
import { learnMapping } from "../../convex/lib/matching/matcher";
import { bulkUpsert, bulkUpsertSeeded, enrichFromScan } from "../../convex/itemVariants/mutations";
import { mergeSides } from "../../hooks/scanner/scanPipeline";
import { requirePermission } from "../../convex/admin/helpers";
import type { Handler, Row } from "../mocks/priceCtx";

jest.mock("../../convex/_generated/server", () => ({
  mutation: (a: { handler: unknown }) => a.handler,
  query: (a: { handler: unknown }) => a.handler,
  internalMutation: (a: { handler: unknown }) => a.handler,
}));
jest.mock("../../convex/_generated/api", () => ({ api: {}, internal: { insights: {} } }));
jest.mock("../../convex/admin/helpers", () => ({ requirePermission: jest.fn() }));
jest.mock("../../convex/lib/globalEnrichment", () => ({ enrichGlobalFromReceipt: jest.fn() }));
jest.mock("../../convex/lib/auth", () => ({ requireCurrentUser: jest.fn() }));

const read = { name: "Baked Beans", quantity: 1, unitPrice: 1.4, size: "415g", unit: "g" };
const receipt = { details: {}, readLines: [read] };

describe("lines shared from a receipt", () => {
  it("are the ones the server read and the saved receipt still holds", () => {
    expect(sharedLines(receipt, [{ ...read }])).toEqual([read]);
  });

  it.each([
    ["an edited price", { unitPrice: 0.01 }],
    ["an edited name", { name: "Caviar" }],
    ["an edited size", { size: "200g" }],
  ])("never include %s", (_case, change) => {
    expect(sharedLines(receipt, [{ ...read, ...change }])).toEqual([]);
  });

  it("count a line once however many times the app repeats it", () => {
    expect(sharedLines(receipt, [read, read, read])).toHaveLength(1);
  });

  it("are none for a receipt the server did not read, or a repeated photo", () => {
    expect(sharedLines({ readLines: [read] }, [read])).toEqual([]);
    expect(sharedLines({ ...receipt, fraudFlags: ["duplicate_hash"] }, [read])).toEqual([]);
    expect(sharedLines({ details: {} }, [read])).toEqual([]);
  });
});

describe("an admin editing someone else's receipt", () => {
  const saved = { _id: "r1", storeName: "Tesco", total: 10 } as never;
  const ctx = () => {
    const db = { patch: jest.fn(), insert: jest.fn(), get: jest.fn() };
    return { db, ctx: { db } as never };
  };
  const allowed = requirePermission as jest.Mock;

  beforeEach(() => allowed.mockResolvedValue({ _id: "admin" }));

  it("changes the shop and total, and logs it", async () => {
    const { db, ctx: c } = ctx();
    await adminEdit(c, saved, { id: "r1", storeName: "Lidl", total: 12 } as never);
    expect(db.patch).toHaveBeenCalledWith("r1", expect.objectContaining({ storeName: "Lidl", total: 12 }));
    expect(db.insert).toHaveBeenCalledWith("adminLogs", expect.objectContaining({ action: "edit_receipt" }));
  });

  it("cannot rewrite item lines", async () => {
    const { db, ctx: c } = ctx();
    await expect(adminEdit(c, saved, { items: [] } as never)).rejects.toThrow("only change");
    expect(db.patch).not.toHaveBeenCalled();
  });

  it("is refused without the permission", async () => {
    allowed.mockRejectedValue(new Error("Permission denied: delete_receipts"));
    const { db, ctx: c } = ctx();
    await expect(adminEdit(c, saved, { total: 1 })).rejects.toThrow("Permission denied");
    expect(db.patch).not.toHaveBeenCalled();
  });
});

describe("shared catalogue writes", () => {
  const variant = { baseItem: "beans", variantName: "Baked Beans", size: "415g", unit: "g", category: "Tins", source: "receipt_discovered", estimatedPrice: 99 };
  const write = async (fn: unknown) => {
    const rows: Row[] = [];
    const db = { query: () => ({ withIndex: () => ({ collect: async () => [] }) }), insert: async (_t: string, row: Row) => rows.push(row), patch: jest.fn() };
    await (fn as Handler)({ db }, { variants: [variant] });
    return rows[0];
  };

  it("takes no price or receipt claim from the app", async () => {
    const row = await write(bulkUpsert);
    expect(row.estimatedPrice).toBeUndefined();
    expect(row.source).toBe("ai_seeded");
  });

  it("keeps the estimate when the server seeds it", async () => {
    expect((await write(bulkUpsertSeeded)).estimatedPrice).toBe(99);
  });

  it("ignores a scan from someone not signed in", async () => {
    const ctx = { auth: { getUserIdentity: async () => null }, db: {} };
    await expect((enrichFromScan as unknown as Handler)(ctx, { baseItem: "beans", size: "415g", unit: "g", category: "Tins" })).resolves.toBeNull();
  });
});

describe("reading a second side", () => {
  const first = { name: "Beans", category: "Tins", quantity: 3, confidence: 40, size: "415g", unit: "g", brand: "Heinz", estimatedPrice: 1, imageStorageId: "a", localImageUri: "file://a" };
  const both = { name: "Baked Beans Heinz", category: "Tins", quantity: 1, confidence: 90, imageStorageId: "a" };

  it("takes the new reading but keeps the count, photo and anything it lacks", () => {
    expect(mergeSides(first, both)).toMatchObject({ name: "Baked Beans Heinz", confidence: 90, quantity: 3, size: "415g", brand: "Heinz", estimatedPrice: 1, localImageUri: "file://a" });
  });

  it("prefers a size found on the new side", () => {
    expect(mergeSides(first, { ...both, size: "200g", unit: "g" })).toMatchObject({ size: "200g" });
  });
});

describe("sharing a receipt's prices", () => {
  const stored = { userId: "u1", details: {}, readLines: [read], items: [read], storeName: "Waitrose", purchaseDate: 9e12, readStoreName: "Aldi", readPurchaseDate: 1000, createdAt: 2000 };
  const share = async (change: object) => {
    const db = { get: async () => ({ ...stored, ...change }), patch: jest.fn() };
    const count = await shareReceiptPrices({ db } as never, "r1" as never);
    return { count, db };
  };
  const enrich = enrichGlobalFromReceipt as jest.Mock;
  beforeEach(() => enrich.mockClear());

  it("uses the shop and date read from the photo, not the edited ones", async () => {
    const { db } = await share({});
    expect(enrich.mock.calls[0][1]).toMatchObject({ storeName: "Aldi", purchaseDate: 1000, items: [read] });
    expect(db.patch).toHaveBeenCalledWith("r1", expect.objectContaining({ sharedAt: expect.any(Number) }));
  });

  it("happens only once", async () => {
    expect((await share({ sharedAt: 1 })).count).toBe(0);
    expect(enrich).not.toHaveBeenCalled();
  });
});

describe("a learned store mapping", () => {
  const known = { _id: "m1", canonicalName: "Beans", confirmationCount: 4, lastConfirmedBy: "u1" };
  const learn = async (name: string, user: string) => {
    const patch = jest.fn();
    const db = { query: () => ({ withIndex: () => ({ first: async () => known }) }), patch };
    await learnMapping({ db } as never, "aldi", "BKD BNS", name, undefined, 1, user as never);
    return patch.mock.calls[0][1].confirmationCount;
  };

  it("counts another person agreeing, not the same person repeating", async () => {
    await expect(learn("Beans", "u2")).resolves.toBe(5);
    await expect(learn("Beans", "u1")).resolves.toBe(4);
  });

  it("starts over when its meaning changes", async () => {
    await expect(learn("Caviar", "u2")).resolves.toBe(1);
  });
});
