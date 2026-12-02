import { conflictsWithQuery, hasQualifierConflict } from "../../convex/lib/itemQualifiers";
import { isDuplicateItemName } from "../../convex/lib/fuzzyMatch";
import { areItemsSimilar } from "../../lib/list/helpers";

describe("qualifier-aware matching", () => {
  it.each([
    ["oat milk", "Whole Milk"],
    ["oat milk", "Milk"],
    ["almond milk", "oat milk"],
    ["whole milk", "semi-skimmed milk"],
    ["skimmed milk", "Semi Skimmed Milk"],
    ["salted butter", "unsalted butter"],
    ["white bread", "brown bread"],
    ["chicken stock", "beef stock"],
  ])("%s is not %s", (a, b) => {
    expect(hasQualifierConflict(a, b)).toBe(true);
    expect(isDuplicateItemName(a, b)).toBe(false);
    expect(areItemsSimilar(a, b)).toBe(false);
  });

  it.each([
    ["semi skimed milk", "Semi-Skimmed Milk"],
    ["whole mlk", "Whole Milk"],
    ["wholemael bread", "wholemeal bread"],
    ["oat milks", "Oat Milk"],
    ["soya milk", "soy milk"],
  ])("typo or spelling variant %s still matches %s", (a, b) => {
    expect(hasQualifierConflict(a, b)).toBe(false);
  });

  it("still treats close typos as duplicates", () => {
    expect(isDuplicateItemName("semi skimed milk", "semi skimmed milk")).toBe(true);
    expect(isDuplicateItemName("brocoli", "broccoli")).toBe(true);
  });

  it("lets a generic search list specific products but not the reverse", () => {
    expect(conflictsWithQuery("milk", "Oat Milk")).toBe(false);
    expect(conflictsWithQuery("milk", "Whole Milk")).toBe(false);
    expect(conflictsWithQuery("oat milk", "Whole Milk")).toBe(true);
    expect(conflictsWithQuery("oat milk", "Milk")).toBe(true);
  });
});
