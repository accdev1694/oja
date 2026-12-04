import { getFallbackItems, mergeSeedItems, type SeedItem } from "../../convex/ai/pantry";
import { WEST_AFRICAN } from "../../convex/lib/cuisineFoodsData";
import { normalizeCategory } from "../../convex/lib/categoryNormalizer";
import { seedItemKey } from "../../convex/lib/seedDedupe";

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
  ])("keeps %s and %s apart", (a, b) => {
    expect(seedItemKey(a)).not.toBe(seedItemKey(b));
  });
});

it("merges both spellings of the rice and pasta category", () => {
  expect(normalizeCategory("Pasta, Rice & Grains")).toBe("Rice, Pasta & Grains");
});
