import { scanPrice } from "../../convex/ai/scanPrice";
import { knownPrice } from "../../convex/lib/knownPrice";
import { priceEvidence } from "../../convex/priceEvidence";
import { mergeSides } from "../../hooks/scanner/scanPipeline";
import { googlePriceSearch } from "../../lib/list/googlePriceSearch";
import { editedPriceSource, scanPriceLabel } from "../../lib/list/scanPriceLabel";

jest.mock("../../convex/_generated/api", () => ({ api: { ai: { estimateItemPrice: "estimate" } }, internal: {} }));
jest.mock("../../convex/lib/knownPrice", () => ({ knownPrice: jest.fn() }));
jest.mock("../../convex/priceEvidence", () => ({ priceEvidence: jest.fn() }));

const paid = knownPrice as jest.Mock;
const evidence = priceEvidence as jest.Mock;
const reading = { name: "Air Mist", brand: "Febreze", size: "185ml", unit: "ml", guess: 3.5 };

function ask(answer: object | null | Error, change: object = {}) {
  const runAction = jest.fn(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { runAction, result: scanPrice({ runAction } as never, { ...reading, ...change }) };
}

beforeEach(() => {
  paid.mockReset().mockResolvedValue(undefined);
  evidence.mockReset().mockResolvedValue({ lines: [] });
});

describe("pricing a scanned product", () => {
  it("uses a receipt price without asking for an estimate", async () => {
    paid.mockResolvedValue({ price: 2.5, source: "personal" });
    const { runAction, result } = ask(null);
    await expect(result).resolves.toEqual({ estimatedPrice: 2.5, priceSource: "personal" });
    expect(runAction).not.toHaveBeenCalled();
  });

  it("asks the list item estimate, brand and size included", async () => {
    const { runAction, result } = ask({ estimatedPrice: 2.4 });
    await expect(result).resolves.toEqual({ estimatedPrice: 2.4, priceSource: "ai" });
    expect(runAction).toHaveBeenCalledWith("estimate", { itemName: "Febreze Air Mist", size: "185ml", unit: "ml" });
  });

  it("claims a paid price only when a size was read", async () => {
    await expect(ask({ estimatedPrice: 2.4, priceSource: "crowdsourced" }).result).resolves.toMatchObject({ priceSource: "crowdsourced" });
    await expect(ask({ estimatedPrice: 2.4, priceSource: "crowdsourced" }, { size: undefined }).result).resolves.toMatchObject({ priceSource: "ai" });
  });

  it.each([["is refused", null], ["fails", new Error("down")]])("falls back to the photo's guess when the estimate %s", async (_case, answer) => {
    paid.mockRejectedValue(new Error("down"));
    await expect(ask(answer).result).resolves.toEqual({ estimatedPrice: 3.5, priceSource: "ai" });
  });

  it("offers nothing when there is nothing", async () => {
    evidence.mockRejectedValue(new Error("down"));
    await expect(ask(null, { guess: undefined }).result).resolves.toEqual({});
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

describe("the Google price search", () => {
  it("names the product, size and shop without repeating the brand", () => {
    const url = googlePriceSearch({ name: "Air Mist Febreze", brand: "Febreze", size: "185 ml", shop: "Tesco" });
    expect(decodeURIComponent(url.split("q=")[1])).toBe("Air Mist Febreze 185 ml Tesco price UK");
  });

  it("encodes what the user typed", () => {
    expect(googlePriceSearch({ name: "M&S Mac & Cheese #1" })).toBe("https://www.google.com/search?q=M%26S%20Mac%20%26%20Cheese%20%231%20price%20UK");
  });
});
