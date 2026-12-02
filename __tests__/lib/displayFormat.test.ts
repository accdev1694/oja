import { displayCategory, formatItemLabel, formatProductName, formatSizeText } from "@/lib/text/displayFormat";
import { formatItemPrice, isEstimatedPrice } from "@/lib/list/priceEstimate";

describe("display formatting", () => {
  it("title cases hyphenated names consistently", () => {
    expect(formatProductName("Semi-skimmed milk")).toBe("Semi-Skimmed Milk");
    expect(formatProductName("Salt and vinegar crisps")).toBe("Salt and Vinegar Crisps");
  });

  it("makes pack and pint sizes readable", () => {
    expect(formatSizeText("6pack")).toBe("6 pack");
    expect(formatSizeText("30pack")).toBe("30 pack");
    expect(formatSizeText("2pint")).toBe("2 pints");
    expect(formatSizeText("1pint")).toBe("1 pint");
    expect(formatItemLabel("Semi-skimmed Milk", "2pint", "pint")).toBe("2 pints Semi-Skimmed Milk");
  });

  it("shows British spelling for the stored category", () => {
    expect(displayCategory("Uncategorized")).toBe("Uncategorised");
    expect(displayCategory("Dairy")).toBe("Dairy");
  });
});

describe("price estimates", () => {
  it("marks AI and unsourced estimated prices", () => {
    expect(isEstimatedPrice({ priceSource: "ai", estimatedPrice: 1.5 })).toBe(true);
    expect(isEstimatedPrice({ estimatedPrice: 1.5 })).toBe(true);
    expect(formatItemPrice(1.5, "GBP", true)).toBe("~£1.50 est.");
  });

  it("does not mark real prices", () => {
    expect(isEstimatedPrice({ priceSource: "personal", estimatedPrice: 1.5 })).toBe(false);
    expect(isEstimatedPrice({ estimatedPrice: 1.5, priceOverride: true })).toBe(false);
    expect(isEstimatedPrice({ priceSource: "ai", actualPrice: 1.4 })).toBe(false);
    expect(formatItemPrice(1.5, "GBP", false)).toBe("£1.50");
  });
});
