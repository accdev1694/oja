import { anchorPrice, area, boundedGuess, Evidence, evidenceLines, isEvidenceFor } from "../../convex/lib/priceAnchors";
import { summarize } from "../../convex/lib/backtestScore";
import { toOpenRow } from "../../convex/openPrices";
import { pricePrompt } from "../../convex/ai/pricePrompt";

jest.mock("../../convex/_generated/server", () => ({
  internalMutation: (a: { handler: unknown }) => a.handler,
  internalAction: (a: { handler: unknown }) => a.handler,
}));
jest.mock("../../convex/_generated/api", () => ({ internal: {} }));

const NOW = Date.parse("2026-12-05");
const DAY = 86_400_000;
const row = (change: Partial<Evidence> = {}): Evidence => ({ price: 1, itemName: "Baked Beans", size: "415g", storeId: "aldi", region: "SW9", date: NOW - DAY, source: "shared", ...change });
const target = { name: "Baked Beans", size: "415g", storeId: "aldi", region: "SW1A 1AA" };
const price = (rows: Evidence[], change: object = {}) => anchorPrice({ ...target, ...change }, rows, NOW);

describe("a price anchored on real evidence", () => {
  it("prefers your own receipt at this shop", () => {
    expect(price([row({ price: 2 }), row({ price: 1.5, source: "own" })])).toMatchObject({ price: 1.5, basis: "same_shop" });
  });

  it("prefers this shop near you, then this shop, then other shops", () => {
    const near = row({ price: 1.1 });
    const far = row({ price: 1.2, region: "M1" });
    const other = row({ price: 3, storeId: "waitrose" });
    expect(price([other, far, near])?.price).toBe(1.1);
    expect(price([other, far])?.price).toBe(1.2);
    expect(price([other])).toMatchObject({ price: 3, basis: "same_size", firm: false });
  });

  it("takes the middle of the newest sightings, not an outlier", () => {
    expect(price([row({ price: 1 }), row({ price: 1.1 }), row({ price: 9 })])?.price).toBe(1.1);
  });

  it("scales a nearby pack size and ignores a distant one", () => {
    expect(price([row({ price: 1, size: "500g" })])).toMatchObject({ price: 0.83, basis: "other_size" });
    expect(price([row({ price: 5, size: "2kg" })])).toBeUndefined();
    expect(price([row({ size: "1l" })])).toBeUndefined();
  });

  it("ignores prices over a year old", () => {
    expect(price([row({ date: NOW - 400 * DAY })])).toBeUndefined();
  });

  it("prices one pack size when none is asked for", () => {
    const pint = row({ price: 0.65, size: "1pt" });
    const four = row({ price: 1.55, size: "4pt" });
    expect(price([pint, four, four], { size: undefined })).toMatchObject({ price: 1.55, size: "4pt" });
  });

  it("does not trust a lone sighting at another shop", () => {
    const typo = row({ price: 150, storeId: "waitrose", region: "M1" });
    const lone = price([typo])!;
    expect(lone.firm).toBe(false);
    expect(price([typo, typo])?.firm).toBe(true);
    expect(price([{ ...typo, reports: 3 }])?.firm).toBe(true);
  });

  it("does not read a country as a postcode area", () => {
    expect([area("UK"), area("United Kingdom"), area("GB")]).toEqual([undefined, undefined, undefined]);
  });

  it("calls a price yours only when every price behind it is", () => {
    const mine = row({ source: "own", storeId: "tesco", region: "SW9" });
    expect(price([mine])?.source).toBe("own");
    expect(price([mine, row({ storeId: "waitrose" }), row({ storeId: "lidl" })])?.source).toBe("shared");
  });

  it("reads a postcode area from either form", () => {
    expect([area("SW1A 1AA"), area("sw9"), area(undefined)]).toEqual(["SW", "SW", undefined]);
  });

  it("matches the same words only, with or without the brand", () => {
    expect(isEvidenceFor("Heinz Baked Beans", { itemName: "Baked Beans", brand: "Heinz" })).toBe(true);
    expect(isEvidenceFor("Baked Beans", { itemName: "Baked Beans With Sausages" })).toBe(false);
  });
});

describe("an AI answer", () => {
  const related = price([row({ price: 1, size: "500g" })])!;

  it("never overrides a price for this exact size", () => {
    expect(boundedGuess(50, price([row({ price: 1.2 })]))).toBe(1.2);
  });

  it("is kept near related evidence and replaced when far from it", () => {
    expect(boundedGuess(1.2, related)).toBe(1.2);
    expect(boundedGuess(8, related)).toBe(0.83);
    expect(boundedGuess("junk", related)).toBe(0.83);
  });

  it.each([0, -1, 5000, NaN, "2.50", undefined])("of %p is dropped when there is nothing to check it against", (guess) => {
    expect(boundedGuess(guess)).toBeUndefined();
  });
});

describe("the question put to the AI", () => {
  it("names the shop, area, size and real prices", () => {
    const asked = pricePrompt({ itemName: "Baked Beans", size: "415g", store: "Aldi", region: "SW", evidence: evidenceLines([row()], NOW), today: new Date(NOW) });
    for (const part of ["2026-12-05", "at Aldi", "postcode area SW", "415g", "£1.00 Baked Beans (415g, aldi, SW, 1 days ago)"]) expect(asked).toContain(part);
  });
});

describe("an Open Prices record", () => {
  const record = {
    id: 7, type: "PRODUCT", currency: "GBP", price: 2.2, date: "2026-12-03", price_is_discounted: false,
    product: { product_name: "Watermelon Bites", brands: "Acme,Other", product_quantity: 200, product_quantity_unit: "g" },
    location: { osm_address_country_code: "GB", osm_name: "Tesco Express", osm_brand: "Tesco", osm_address_postcode: "KT6 4NS" },
  };

  it("becomes a row with its shop, size and postcode", () => {
    expect(toOpenRow(record, NOW)).toMatchObject({ sourceId: 7, price: 2.2, size: "200g", brand: "Acme", storeId: "tesco", postcode: "KT6 4NS" });
  });

  it.each([
    ["a discount", { price_is_discounted: true }],
    ["another currency", { currency: "EUR" }],
    ["a shop outside the UK", { location: { osm_address_country_code: "FR" } }],
    ["a loose category price", { type: "CATEGORY" }],
    ["a nameless product", { product: {} }],
    ["an old price", { date: "2024-01-01" }],
    ["an absurd price", { price: 5000 }],
    ["a duplicate", { duplicate_of: 3 }],
  ])("is skipped for %s", (_case, change) => {
    expect(toOpenRow({ ...record, ...change }, NOW)).toBeUndefined();
  });
});

describe("the accuracy score", () => {
  it("reports how close the answers came and how many there were", () => {
    expect(summarize([{ actual: 1, estimate: 1.05 }, { actual: 2, estimate: 3 }, { actual: 1 }])).toEqual({ tried: 3, answered: 2, typicalErrorPct: 27.5, within10Pct: 50, within25Pct: 50 });
  });

  it("says nothing when nothing was answered", () => {
    expect(summarize([{ actual: 1 }]).typicalErrorPct).toBeNull();
  });
});
