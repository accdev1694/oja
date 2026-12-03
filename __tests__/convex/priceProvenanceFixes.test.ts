/** Price labels must survive from the add form, through the pantry, to the list. */
import { create } from "../../convex/listItems/core";
import { addFromPantryBulk } from "../../convex/listItems/batch";
import { restockFromCheckedItems } from "../../convex/pantry/restock";
import { listSourceFromPantry, pantrySourceFromListItem } from "../../convex/lib/priceSource";
import { getEmergencyPriceEstimate } from "../../convex/lib/priceValidator";
import { priceOrigin } from "../../lib/list/priceOrigin";
import { makeCtx, type Handler } from "../mocks/priceCtx";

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

const users = [{ _id: "u1" }];
const add = create as unknown as Handler;
const base = { listId: "l1", quantity: 1 };

describe("priceOrigin", () => {
  const suggestion = { estimatedPrice: 1.4, priceSource: "crowdsourced" };

  it("keeps the source of a suggestion's price", () => {
    expect(priceOrigin(1.4, { suggestion })).toBe("crowdsourced");
    expect(priceOrigin(1.4, { suggestion: { ...suggestion, priceSource: "personal" } })).toBe("personal");
  });

  it("prefers typed, then the variant, then the community estimate", () => {
    expect(priceOrigin(1.4, { typed: true, suggestion })).toBe("manual");
    expect(priceOrigin(2, { variant: { price: 2, priceSource: "ai_estimate" }, suggestion })).toBe("ai");
    expect(priceOrigin(3, { estimate: { price: 3, storeName: "Tesco" } })).toBe("crowdsourced");
    expect(priceOrigin(3, { estimate: { price: 3, storeName: "AI Estimate" } })).toBe("ai");
  });

  it("claims nothing for an unrecognised or missing price", () => {
    expect(priceOrigin(9, { suggestion })).toBeUndefined();
    expect(priceOrigin(undefined, { typed: true })).toBeUndefined();
  });
});

describe("listItems.create confidence", () => {
  it.each([
    ["personal", 0.8],
    ["crowdsourced", 0.8],
    ["ai", 0.5],
  ])("stores a %s price as such, not as a rough fallback", async (priceSource, confidence) => {
    const { ctx, inserts } = makeCtx({ users });
    await add(ctx, { ...base, name: "Hummus", estimatedPrice: 1.4, priceSource });
    expect(inserts[0]).toMatchObject({ priceSource, priceConfidence: confidence });
  });

  it("marks only the keyword fallback as rough, without inventing a size", async () => {
    const { ctx, inserts } = makeCtx({ users });
    await add(ctx, { ...base, name: "Apples" });
    expect(inserts[0]).toMatchObject({ priceSource: "ai", priceConfidence: 0.3, estimatedPrice: 1 });
    expect(inserts[0].size).not.toBe("500g");
  });
});

describe("emergency sizes", () => {
  it.each(["Apples", "Tea", "Salmon", "Peanut Butter", "Oat Milk", "Spaghetti", "Liquorice"])(
    "invents none for %s",
    (name) => {
      expect(getEmergencyPriceEstimate(name, "Snacks & Sweets")).toMatchObject({ size: "per item", unit: "each" });
    }
  );

  it.each([
    ["Milk", "2 pints"], ["Bread", "800g"], ["Eggs", "6 pack"], ["Butter", "250g"],
    ["Chicken", "500g"], ["Rice", "1kg"], ["Pasta", "500g"],
  ])("keeps the old assumed size for %s", (name, size) => {
    expect(getEmergencyPriceEstimate(name).size).toBe(size);
  });
});

describe("pantry price origin", () => {
  it.each([
    [{ actualPrice: 2, priceSource: "ai" as const }, "personal", "personal"],
    [{ priceSource: "manual" as const }, "user", "manual"],
    [{ priceOverride: true, priceSource: "ai" as const }, "user", "manual"],
    [{ priceSource: "personal" as const }, "personal", "personal"],
    [{ priceSource: "crowdsourced" as const }, "crowdsourced", "crowdsourced"],
    [{ priceSource: "ai" as const }, "ai_estimate", "ai"],
  ])("%j round-trips through the pantry", (item, pantry, list) => {
    expect(pantrySourceFromListItem(item)).toBe(pantry);
    expect(listSourceFromPantry(pantry)).toBe(list);
  });

  it("saves the ticked item's origin on restock", async () => {
    const { ctx, patch } = makeCtx(
      {
        users,
        listItems: [
          { _id: "i1", isChecked: true, pantryItemId: "p1", estimatedPrice: 2, priceSource: "ai" },
          { _id: "i2", isChecked: true, pantryItemId: "p2", actualPrice: 3, priceSource: "ai" },
        ],
      },
      { l1: { _id: "l1", userId: "u1" }, p1: { _id: "p1", userId: "u1" }, p2: { _id: "p2", userId: "u1" } }
    );
    await (restockFromCheckedItems as unknown as Handler)(ctx, { listId: "l1" });
    expect(patch.mock.calls[0][1]).toMatchObject({ lastPrice: 2, priceSource: "ai_estimate" });
    expect(patch.mock.calls[1][1]).toMatchObject({ lastPrice: 3, priceSource: "personal" });
  });

  it("does not turn an older ticked-item price into an AI one on bulk add", async () => {
    const { ctx, inserts } = makeCtx(
      { users },
      { p1: { _id: "p1", userId: "u1", name: "Hummus", category: "Other", lastPrice: 2, priceSource: "shopping_list" } }
    );
    await (addFromPantryBulk as unknown as Handler)(ctx, { listId: "l1", pantryItemIds: ["p1"] });
    expect(inserts[0].priceSource).toBe("personal");
  });
});
