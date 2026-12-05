import { EMPTY_PREFILL, autoFill, coversTerm, clearPrefill, pickSuggestion, typePrice } from "../../lib/list/prefill";
import { addedItemId } from "../../lib/list/addedItem";
import { mergeSeedItems, type SeedItem } from "../../convex/ai/pantry";
import { estimateItemPrice } from "../../convex/ai/pricing";
import { getDaysUntilTrialEnd } from "../../convex/nurture/config";
import type { ItemSuggestion } from "../../hooks/useItemSuggestions";

jest.mock("../../convex/_generated/server", () => ({
  action: (a: { handler: unknown }) => a.handler,
  internalQuery: (a: { handler: unknown }) => a.handler,
}));
jest.mock("../../convex/_generated/api", () => ({
  api: { users: {}, aiUsage: {}, ai: {} },
  internal: { priceEvidence: {} },
}));
jest.mock("../../convex/ai/shared", () => ({}));

const milk: ItemSuggestion = {
  name: "Whole Milk", source: "pantry", similarity: 1, isExactMatch: true,
  pantryItemId: "p1", estimatedPrice: 1.5, size: "2pt",
};

describe("suggestion prefill", () => {
  it("drops the previous suggestion's size, price and pantry link", () => {
    expect(clearPrefill(autoFill(EMPTY_PREFILL, milk))).toEqual(EMPTY_PREFILL);
    expect(clearPrefill(pickSuggestion(milk))).toEqual(EMPTY_PREFILL);
  });

  it("keeps a typed price through auto-fill and clearing", () => {
    const typed = typePrice(EMPTY_PREFILL, "2.20");
    const filled = autoFill(typed, milk);
    expect(filled).toMatchObject({ price: "2.20", size: "2pt", priceTyped: true });
    expect(clearPrefill(filled)).toMatchObject({ price: "2.20", size: "", suggestion: null });
  });
});

describe("addedItemId", () => {
  it("only returns an id for a newly added item", () => {
    expect(addedItemId({ status: "added", itemId: "i1" })).toBe("i1");
    expect(addedItemId({ status: "bumped", itemId: "i1" })).toBeNull();
    expect(addedItemId({ status: "duplicate" })).toBeNull();
    expect(addedItemId(undefined)).toBeNull();
  });
});

describe("mergeSeedItems", () => {
  const make = (prefix: string, n: number): SeedItem[] =>
    Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i}`, category: "c", stockLevel: "stocked" }));
  const count = (items: SeedItem[], prefix: string) => items.filter((i) => i.name.startsWith(prefix)).length;

  it("keeps every AI item when the curated list alone would fill the target", () => {
    const merged = mergeSeedItems(make("cur", 200), make("ai", 80), [], 200);
    expect(merged).toHaveLength(200);
    expect(count(merged, "ai")).toBe(80);
    expect(count(merged, "cur")).toBe(120);
  });

  it("keeps some curated staples after a full generation, within the onboarding cap", () => {
    const merged = mergeSeedItems(make("cur", 200), make("ai", 200), [], 200);
    expect(merged).toHaveLength(250);
    expect(count(merged, "ai")).toBe(200);
    expect(count(merged, "cur")).toBe(50);
  });
});

describe("estimateItemPrice", () => {
  it("does nothing when nobody is signed in", async () => {
    const ctx = { runQuery: jest.fn().mockResolvedValue(null), runMutation: jest.fn() };
    const handler = estimateItemPrice as unknown as (c: unknown, a: unknown) => Promise<unknown>;
    await expect(handler(ctx, { itemName: "milk" })).resolves.toBeNull();
    expect(ctx.runMutation).not.toHaveBeenCalled();
  });

  const throttled = (size: string) => ({
    auth: { getUserIdentity: async () => ({ subject: "c1" }) },
    runQuery: jest.fn()
      .mockResolvedValueOnce({ _id: "u1" })
      .mockResolvedValueOnce({ lines: [], anchor: { price: 1.15, firm: true, size, basis: "same_size" } }),
    runMutation: jest.fn().mockResolvedValue({ allowed: false }),
  });

  it.each([
    ["500g", "500g", "g", "crowdsourced"],
    ["per item", undefined, undefined, undefined],
  ])("returns a receipt price's %s pack ready to save", async (size, defaultSize, defaultUnit, source) => {
    const handler = estimateItemPrice as unknown as (c: unknown, a: unknown) => Promise<Record<string, unknown>>;
    const answer = await handler(throttled(size), { itemName: "milk" });
    expect(answer).toMatchObject({ estimatedPrice: 1.15 });
    expect(answer.priceSource).toBe(source);
    expect([answer.defaultSize, answer.defaultUnit]).toEqual([defaultSize, defaultUnit]);
  });
});

describe("getDaysUntilTrialEnd", () => {
  const DAY = 24 * 60 * 60 * 1000;

  it("counts running trials like the screens do and keeps old ones negative", () => {
    expect(getDaysUntilTrialEnd(Date.now() + 3 * DAY)).toBe(3);
    expect(getDaysUntilTrialEnd(Date.now() - 5 * DAY)).toBeLessThan(0);
    expect(getDaysUntilTrialEnd(undefined)).toBeNull();
  });
});

describe("coversTerm", () => {
  it.each([
    ["milk", "Whole Milk"],
    ["chiken", "Chicken Breast"],
    ["egg", "Free Range Eggs"],
    ["semi skimmed", "Semi-Skimmed Milk"],
  ])("lets %s fill from %s", (term, name) => expect(coversTerm(term, name)).toBe(true));

  it.each([
    ["oat milk", "Wholegrain Porridge Oats"],
    ["oat milk", "Whole Milk"],
    ["salmon fillets", "Chicken Fillets"],
  ])("does not let %s fill from %s", (term, name) => expect(coversTerm(term, name)).toBe(false));
});
