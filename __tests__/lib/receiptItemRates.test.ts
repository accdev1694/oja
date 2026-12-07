import { sanitizeReceiptItems } from "../../convex/lib/receiptItems";

describe("receipt lines with a printed rate", () => {
  it("uses the amount charged, not the per-kilo rate, for one item", () => {
    const [item] = sanitizeReceiptItems([{ name: "Loose Carrots", quantity: 1, unitPrice: 2.4, totalPrice: 1.2 }]);
    expect(item).toMatchObject({ unitPrice: 1.2, totalPrice: 1.2 });
  });

  it("leaves a normal line and multi-quantity lines alone", () => {
    const [plain] = sanitizeReceiptItems([{ name: "Beans", quantity: 1, unitPrice: 1.4, totalPrice: 1.4 }]);
    const [multi] = sanitizeReceiptItems([{ name: "Beans", quantity: 2, unitPrice: 1.4, totalPrice: 2.8 }]);
    expect(plain.unitPrice).toBe(1.4);
    expect(multi.unitPrice).toBe(1.4);
  });

  it("ignores a rate within a penny of the total and lines with no total", () => {
    const [close] = sanitizeReceiptItems([{ name: "Beans", quantity: 1, unitPrice: 1.41, totalPrice: 1.4 }]);
    const [none] = sanitizeReceiptItems([{ name: "Beans", quantity: 1, unitPrice: 1.4 }]);
    expect(close.unitPrice).toBe(1.41);
    expect(none.unitPrice).toBe(1.4);
  });
});
