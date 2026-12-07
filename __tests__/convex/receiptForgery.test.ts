import { create, update } from "../../convex/receipts/core";
import { processEarnPoints } from "../../convex/points";
import { enrichGlobalFromReceipt } from "../../convex/lib/globalEnrichment";

jest.mock("../../convex/points", () => ({ processEarnPoints: jest.fn(async () => ({ earned: true, pointsAmount: 150 })) }));
jest.mock("../../convex/lib/analytics", () => ({ trackFunnelEvent: jest.fn(), trackActivity: jest.fn() }));
jest.mock("../../convex/lib/globalEnrichment", () => ({ enrichGlobalFromReceipt: jest.fn() }));

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };

function fakeDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = { users: [{ _id: "user", clerkId: "clerk" }], ...seed };
  const all = () => Object.values(tables).flat();
  let next = 0;
  const db = {
    query: (table: string) => ({
      withIndex: (_name: string, build?: (q: unknown) => unknown) => {
        const wanted: [string, unknown][] = [];
        const q = { eq: (f: string, value: unknown) => { wanted.push([f, value]); return q; }, gte: () => q, lt: () => q };
        build?.(q);
        const rows = () => (tables[table] ?? []).filter((row) => wanted.every(([f, value]) => row[f] === undefined || row[f] === value));
        const chain = { filter: () => chain, order: () => chain, collect: async () => rows(), take: async () => rows(), first: async () => rows()[0] ?? null, unique: async () => rows()[0] ?? null };
        return chain;
      },
    }),
    get: async (id: string) => all().find((row) => row._id === id) ?? null,
    insert: async (table: string, value: object) => { const _id = `${table}${next++}`; (tables[table] ??= []).push({ ...value, _id }); return _id; },
    patch: async (id: string, value: object) => { Object.assign(all().find((row) => row._id === id) as Row, value); },
    delete: async (id: string) => { for (const key of Object.keys(tables)) tables[key] = tables[key].filter((row) => row._id !== id); },
  };
  return { tables, ctx: { db, scheduler: { runAfter: async () => undefined }, auth: { getUserIdentity: async () => ({ subject: "clerk" }) } } };
}

const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const sent = { imageStorageId: "photo", imageHash: "made-up", storeName: "Tesco", total: 50, purchaseDate: Date.parse(yesterday), imageQuality: 95, items: [{ name: "Milk", quantity: 1, unitPrice: 50, totalPrice: 50 }] };
const reading = { _id: "reading", userId: "user", imageStorageId: "photo", imageHash: "real", storeName: "Lidl", total: 13.9, purchaseDate: yesterday, imageQuality: 90, details: { receiptNumber: "055263/01" }, createdAt: Date.now() };

describe("only server-read receipts earn", () => {
  beforeEach(() => jest.mocked(processEarnPoints).mockClear());

  it("gives nothing for receipt data the server never read", async () => {
    const { ctx, tables } = fakeDb({});
    await (create as unknown as Handler)._handler(ctx, sent);
    expect(processEarnPoints).not.toHaveBeenCalled();
    expect(tables.receipts[0].fraudFlags).toEqual(["unverified"]);
    expect(enrichGlobalFromReceipt).not.toHaveBeenCalled();
  });

  it("judges a read receipt on the server's values, once", async () => {
    const { ctx, tables } = fakeDb({ receiptReadings: [reading] });
    await (create as unknown as Handler)._handler(ctx, sent);
    expect(processEarnPoints).toHaveBeenCalledTimes(1);
    expect(tables.receiptHashes[0]).toMatchObject({ imageHash: "real", storeName: "Lidl", totalAmount: 13.9, numberKey: "05526301" });
    expect(tables.receiptReadings).toEqual([]);
  });

  it("cannot earn by editing a saved receipt", async () => {
    const saved = { _id: "r1", userId: "user", processingStatus: "completed", imageHash: "real", items: [], total: 0 };
    const { ctx } = fakeDb({ receipts: [saved] });
    await (update as unknown as Handler)._handler(ctx, { id: "r1", processingStatus: "completed", imageHash: "new-hash" });
    expect(processEarnPoints).not.toHaveBeenCalled();
    expect(saved.imageHash).toBe("real");
  });
});
