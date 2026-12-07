/** Each size keeps its own shared price. */
import { enrichGlobalFromReceipt } from "../../convex/lib/globalEnrichment";
import type { MutationCtx } from "../../convex/_generated/server";
import type { Id } from "../../convex/_generated/dataModel";

async function scan(existing: Record<string, unknown>[], size?: string, unit?: string) {
  const patch = jest.fn();
  const insert = jest.fn();
  const db = {
    get: async () => ({}),
    query: (table: string) => ({ withIndex: () => ({ collect: async () => (table === "currentPrices" ? existing : []) }) }),
    patch,
    insert,
  };
  await enrichGlobalFromReceipt({ db } as unknown as MutationCtx, {
    userId: "u" as Id<"users">,
    storeName: "Lidl",
    purchaseDate: 5,
    items: [{ name: "Milk", quantity: 1, unitPrice: 1.65, size, unit }],
  });
  return { patched: patch.mock.calls.map((c) => c[0]), added: insert.mock.calls.filter((c) => c[0] === "currentPrices") };
}

const two = { _id: "two", size: "2 pints", unit: "pint", unitPrice: 1.2, reportCount: 1, lastSeenDate: 1 };

describe("shared price rows by size", () => {
  it("adds a row for another size and leaves the old one", async () => {
    const result = await scan([two], "4 pints", "pint");
    expect(result.patched).toEqual([]);
    expect(result.added).toHaveLength(1);
  });

  it("adds to the row of the same size", async () => {
    expect((await scan([two], "2 pints", "pint")).patched).toEqual(["two"]);
  });

  it("does not put an unsized line onto a sized row", async () => {
    const result = await scan([two]);
    expect(result.patched).toEqual([]);
    expect(result.added).toHaveLength(1);
  });
});
