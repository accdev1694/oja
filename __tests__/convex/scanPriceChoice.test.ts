import { scanPrice } from "../../convex/ai/scanPrice";
import { knownPrice } from "../../convex/lib/knownPrice";
import { priceEvidence } from "../../convex/priceEvidence";
import { mergeSides } from "../../hooks/scanner/scanPipeline";
import { googlePriceSearch } from "../../lib/list/googlePriceSearch";
import { popupPlacement } from "../../lib/list/popupPlacement";
import { editedPriceSource, scanPriceLabel } from "../../lib/list/scanPriceLabel";

jest.mock("../../convex/lib/knownPrice", () => ({ knownPrice: jest.fn() }));
jest.mock("../../convex/priceEvidence", () => ({ priceEvidence: jest.fn() }));

const paid = knownPrice as jest.Mock;
const evidence = priceEvidence as jest.Mock;
const reading = { name: "Air Mist", brand: "Febreze", size: "185ml", unit: "ml", guess: 3.5 };

const ask = (change: object = {}) => scanPrice({} as never, { ...reading, ...change });
const anchored = (change: object = {}) =>
  evidence.mockResolvedValue({ lines: [], anchor: { price: 2.5, firm: true, tier: 1, confidence: 0.9, source: "shared", ...change } });

beforeEach(() => {
  paid.mockReset().mockResolvedValue(undefined);
  evidence.mockReset().mockResolvedValue({ lines: [] });
});

describe("pricing a scanned product", () => {
  it("uses a receipt price first", async () => {
    paid.mockResolvedValue({ price: 2.5, source: "personal" });
    await expect(ask()).resolves.toEqual({ estimatedPrice: 2.5, priceSource: "personal" });
    expect(evidence).not.toHaveBeenCalled();
  });

  it("takes firm evidence over the photo's guess", async () => {
    anchored();
    await expect(ask()).resolves.toEqual({ estimatedPrice: 2.5, priceSource: "crowdsourced" });
    anchored({ source: "own" });
    await expect(ask()).resolves.toMatchObject({ priceSource: "personal" });
  });

  it("claims a paid price only when a size was read", async () => {
    anchored();
    await expect(ask({ size: undefined, unit: undefined })).resolves.toEqual({ estimatedPrice: 2.5, priceSource: "ai" });
  });

  it("calls the photo's guess an estimate, even when the lookups fail", async () => {
    paid.mockRejectedValue(new Error("down"));
    evidence.mockRejectedValue(new Error("down"));
    await expect(ask()).resolves.toEqual({ estimatedPrice: 3.5, priceSource: "ai" });
    await expect(ask({ guess: undefined })).resolves.toEqual({});
  });
});

describe("the label under a scanned price", () => {
  const read = { name: "Air Mist Febreze", brand: "Febreze", size: "185ml", estimatedPrice: 2.5, priceSource: "personal" as const };
  const shown = { name: read.name, brand: read.brand, size: read.size, price: "2.50" };

  it("says where an untouched price came from", () => {
    expect(scanPriceLabel(editedPriceSource(read, shown))).toBe("From your receipt");
  });

  it("calls a changed price typed", () => {
    expect(editedPriceSource(read, { ...shown, price: "3" })).toBe("manual");
  });

  it("calls a retyped figure typed, so a later guess cannot replace it", () => {
    expect(editedPriceSource({ ...read, priceSource: undefined }, { ...shown, typed: true })).toBe("manual");
  });

  it.each([{ size: "300ml" }, { name: "Gel" }, { brand: "Glade" }])("stops claiming a receipt once the product is changed to %o", (change) => {
    expect(editedPriceSource(read, { ...shown, ...change })).toBe("ai");
  });

  it("says nothing with no price", () => {
    expect(scanPriceLabel(editedPriceSource(read, { ...shown, price: "" }))).toBeNull();
  });

  it("keeps the source with the price across a second side", () => {
    const first = { name: "A", category: "Other", quantity: 1, confidence: 90, imageStorageId: "i", estimatedPrice: 2, priceSource: "personal" as const };
    expect(mergeSides(first, { ...first, estimatedPrice: 3, priceSource: undefined })).toMatchObject({ estimatedPrice: 3, priceSource: undefined });
    expect(mergeSides(first, { ...first, estimatedPrice: undefined, priceSource: undefined })).toMatchObject({ estimatedPrice: 2, priceSource: "personal" });
  });
});

describe("the price search panel", () => {
  const screen = 900;
  const insets = { top: 40, bottom: 40 };
  const place = (top: number) => popupPlacement({ top, height: 50 }, screen, insets);

  it("goes below a link near the top and above one near the bottom", () => {
    expect(place(150).top).toBe(208);
    const low = place(700);
    expect(low.top + low.height).toBe(692);
  });

  it("stays on screen when neither side has room", () => {
    const tight = popupPlacement({ top: 200, height: 50 }, 480, insets);
    expect(tight.top).toBeGreaterThanOrEqual(48);
    expect(tight.top + tight.height).toBeLessThanOrEqual(432);
  });
});

describe("the Google price search", () => {
  it("names the product, size and shop without repeating the brand", () => {
    const url = googlePriceSearch({ name: "Air Mist Febreze", brand: "Febreze", size: "185 ml", shop: "Tesco" });
    expect(decodeURIComponent(url.split("q=")[1])).toBe("Air Mist Febreze 185 ml Tesco price UK");
  });

  it("encodes what the user typed", () => {
    expect(googlePriceSearch({ name: "M&S Mac & Cheese #1" })).toBe("https://www.google.com/search?q=M%26S%20Mac%20%26%20Cheese%20%231%20price%20UK");
  });
});
