import { getFallbackItems, mergeSeedItems, type SeedItem } from "../../convex/ai/pantry";
import { WEST_AFRICAN } from "../../convex/lib/cuisineFoodsData";
import { normalizeCategory } from "../../convex/lib/categoryNormalizer";
import { newPantryItems, seedItemKey } from "../../convex/lib/seedDedupe";
import { sanitizeReceiptHeader, sanitizeReceiptItems } from "../../convex/lib/receiptItems";
import { isDuplicateItem } from "../../convex/lib/fuzzyMatch";

const aiItems = (count: number, source: "local" | "cultural"): SeedItem[] =>
  Array.from({ length: count }, (_, i) => ({
    name: `${source} thing ${i}`,
    category: "World Foods",
    stockLevel: "stocked" as const,
    source,
  }));

describe("onboarding seeding with a chosen cuisine", () => {
  const curated = getFallbackItems("United Kingdom", ["west-african", "british"]);

  it("keeps the whole West African list alongside a full AI generation", () => {
    const merged = mergeSeedItems(curated, [...aiItems(120, "local"), ...aiItems(80, "cultural")], [], 200);
    const names = new Set(merged.map((item) => item.name));
    expect(WEST_AFRICAN.filter((item) => !names.has(item.name))).toEqual([]);
    expect(merged.filter((item) => item.name.startsWith("cultural thing"))).toHaveLength(80);
    expect(merged.length).toBeLessThanOrEqual(250);
  });

  it("gives every chosen cuisine a share when there are too many to fit", () => {
    const many = getFallbackItems("United Kingdom", ["west-african", "indian", "chinese", "caribbean", "italian", "mexican", "polish"]);
    expect(many.map((item) => item.name)).toContain(WEST_AFRICAN[0].name);
    expect(many.filter((item) => item.source === "local").length).toBeGreaterThan(0);
    expect(many.length).toBeLessThanOrEqual(200);
  });
});

describe("seedItemKey", () => {
  it.each([
    ["Milk (whole)", "Whole Milk"],
    ["Eggs (large)", "Free Range Eggs"],
    ["Natural Yoghurt", "Yogurt (natural)"],
    ["Tomatoes (chopped)", "Chopped Tomatoes"],
    ["Salt (table)", "Salt"],
  ])("treats %s and %s as one item", (a, b) => {
    expect(seedItemKey(a)).toBe(seedItemKey(b));
  });

  it.each([
    ["Whole Milk", "Coconut Milk"],
    ["Ground Coffee", "Coffee (instant)"],
    ["Palm Oil", "Groundnut Oil"],
    ["Rice Pudding", "Pudding Rice"],
  ])("keeps %s and %s apart", (a, b) => {
    expect(seedItemKey(a)).not.toBe(seedItemKey(b));
  });
});

it("merges both spellings of the rice and pasta category", () => {
  expect(normalizeCategory("Pasta, Rice & Grains")).toBe("Rice, Pasta & Grains");
});

it("keeps every chosen-cuisine food through the save, for two cuisines", () => {
  for (const second of ["japanese", "east-african"]) {
    const seed = getFallbackItems("United Kingdom", ["west-african", second]);
    const saved = new Set(newPantryItems(seed, [], true, isDuplicateItem).map((item) => item.name));
    expect(WEST_AFRICAN.filter((item) => !saved.has(item.name))).toEqual([]);
    if (second === "east-african") expect(saved.has("Cassava Flour")).toBe(true);
  }
});

describe("sanitizeReceiptItems", () => {
  it("drops the nulls the receipt reader returns for unprinted sizes", () => {
    const [milk] = sanitizeReceiptItems([
      { name: "Milk", size: null, unit: null, category: null, quantity: null, unitPrice: 1.15, totalPrice: null, confidence: null },
    ]);
    expect(milk).toEqual({ name: "Milk", quantity: 1, unitPrice: 1.15, totalPrice: 1.15 });
  });

  it("works out a missing unit price and skips unusable lines", () => {
    expect(sanitizeReceiptItems([null, { name: null }, { name: "Eggs", quantity: 2, unitPrice: null, totalPrice: "£4.00" }])).toEqual([
      { name: "Eggs", quantity: 2, unitPrice: 2, totalPrice: 4 },
    ]);
  });
});

describe("sanitizeReceiptHeader", () => {
  it("replaces header values the save would reject", () => {
    const header = sanitizeReceiptHeader({
      storeName: { name: "Tesco" }, storeAddress: ["1 High St"], purchaseDate: "29/01/2026",
      total: -1.15, subtotal: 5012345678900, tax: null,
    });
    expect(header).toMatchObject({ storeName: "Unknown Store", storeAddress: "", total: 0, subtotal: 0, tax: 0 });
    expect(header.purchaseDate).toBe("");
  });

  it("keeps good values and never adds VAT on top of till prices", () => {
    const good = { storeName: "Tesco", storeAddress: "1 High St", purchaseDate: "2026-12-03", total: 11, subtotal: 10, tax: 1 };
    expect(sanitizeReceiptHeader(good)).toEqual({ ...good, subtotal: 11, tax: 0 });
  });
});
