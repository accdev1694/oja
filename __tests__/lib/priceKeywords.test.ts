import { resolveCategory } from "../../convex/lib/priceKeywords";
import { getEmergencyPriceEstimate } from "../../convex/lib/priceValidator";
import { listSourceFromPantry } from "../../convex/lib/priceSource";
import { seedPriceSource } from "../../convex/pantry/seedPrice";
import { getCuisineFoods } from "../../convex/lib/cuisineFoods";

describe("keyword estimates", () => {
  it.each([
    ["Salmon Fillets", 4.5, "Meat & Seafood"],
    ["Oat Milk", 1.6, "Dairy & Eggs"],
    ["Coconut Milk", 1.2, "Tinned & Canned"],
    ["Beef Mince", 3.5, "Meat & Seafood"],
    ["Milk Chocolate", 1.5, "Snacks & Sweets"],
    ["Whole Milk", 1.15, "Dairy & Eggs"],
  ])("%s", (name, price, category) => {
    expect(getEmergencyPriceEstimate(name).price).toBe(price);
    expect(resolveCategory(name, "Uncategorized")).toBe(category);
  });

  it("does not match inside other words", () => {
    expect(getEmergencyPriceEstimate("Eggplant").price).toBe(1.5);
    expect(getEmergencyPriceEstimate("Liquorice").price).toBe(1.5);
  });

  it("keeps a real category", () => {
    expect(resolveCategory("Salmon", "Frozen")).toBe("Frozen");
  });
});

describe("price provenance", () => {
  it("only trusts receipt, typed and crowdsourced pantry prices", () => {
    expect(listSourceFromPantry("receipt")).toBe("personal");
    expect(listSourceFromPantry("user")).toBe("manual");
    expect(listSourceFromPantry("crowdsourced")).toBe("crowdsourced");
    expect(listSourceFromPantry("ai_estimate")).toBe("ai");
    expect(listSourceFromPantry("default_estimate")).toBe("ai");
    expect(listSourceFromPantry(undefined)).toBe("ai");
  });

  it("labels built-in starter prices honestly", () => {
    const item = getCuisineFoods(["british"]).find((i) => i.estimatedPrice !== undefined);
    if (!item || item.estimatedPrice === undefined) throw new Error("no priced starter item");
    expect(seedPriceSource(item.name, item.estimatedPrice)).toBe("default_estimate");
    expect(seedPriceSource("Something Else", 1)).toBe("ai_estimate");
  });
});
