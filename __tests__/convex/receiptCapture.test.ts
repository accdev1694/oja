import { editItemName, editItemPrice } from "../../lib/receipts/editItem";
import { sanitizeReceiptDetails } from "../../convex/lib/receiptDetails";
import { correctClientTotal, receiptTotals } from "../../convex/lib/receiptTotals";
import { isSameReceipt } from "../../convex/lib/receiptValidation";

describe("sanitizeReceiptDetails", () => {
  it("keeps what a Lidl receipt prints", () => {
    expect(sanitizeReceiptDetails({
      purchaseTime: "10:07", receiptNumber: "055263/01", vatNumber: "GB350396892", paymentMethod: "Cash",
      amountTendered: 20, changeGiven: -6.1, discounts: [],
      vatBreakdown: [{ code: "A", rate: 0, sales: 2.65, vat: 0 }, { code: "B", rate: "20%", sales: 11.25, vat: 1.88 }],
    })).toEqual({
      purchaseTime: "10:07", receiptNumber: "055263/01", vatNumber: "GB350396892", paymentMethod: "cash",
      amountTendered: 20, changeGiven: 6.1,
      vatBreakdown: [{ code: "A", rate: 0, sales: 2.65, vat: 0 }, { code: "B", rate: 20, sales: 11.25, vat: 1.88 }],
    });
  });

  it("drops nulls, unreadable values and anything that looks like a card", () => {
    expect(sanitizeReceiptDetails({
      purchaseTime: "25:99", receiptNumber: "4111 1111 1111 1111", vatNumber: "**** 1234", paymentMethod: "bitcoin",
      amountTendered: null, vatBreakdown: [{ rate: null }], discounts: [null, { amount: 0 }],
    })).toEqual({});
  });
});

describe("totals", () => {
  const items = [{ totalPrice: 10 }, { totalPrice: 3.9 }];

  it("does not add VAT to a saved receipt whose items already reach the total", () => {
    expect(receiptTotals({ items, total: 13.9, tax: 1.88 }, items)).toMatchObject({ total: 13.9 });
  });

  it("takes discounts off, including for an app that forgot them", () => {
    const basis = { items, total: 12.9, discounts: [{ amount: 1 }] };
    expect(receiptTotals(basis, items)).toMatchObject({ discount: 1, total: 12.9 });
    expect(correctClientTotal(basis, items, 13.9)).toBe(12.9);
    expect(correctClientTotal(basis, items, 12.9)).toBe(12.9);
  });

  it("never adds stored VAT, even when a line was missed", () => {
    const basis = { items: [{ totalPrice: 8 }], total: 10, tax: 1.67 };
    expect(correctClientTotal(basis, [{ totalPrice: 8 }, { totalPrice: 2 }], 11.67)).toBe(10);
  });

  it("stops an older app adding stored VAT again", () => {
    const basis = { items, total: 13.9, tax: 1.88 };
    expect(correctClientTotal(basis, [{ totalPrice: 10.5 }, { totalPrice: 3.9 }], 16.28)).toBe(14.4);
  });

  it("keeps the saved line untouched when it is edited", () => {
    const saved = { name: "Milk", quantity: 2, unitPrice: 1, totalPrice: 2, size: "500ml", unit: "ml" };
    expect(editItemPrice(saved, "3")).toMatchObject({ totalPrice: 3, unitPrice: 1.5 });
    expect(editItemName(saved, "Bread")).toMatchObject({ name: "Bread", size: undefined });
    expect(editItemName(saved, "1L Milk")).toMatchObject({ name: "Milk", size: "1l" });
    expect(saved).toMatchObject({ name: "Milk", totalPrice: 2, size: "500ml" });
  });

  it("ignores discounts already reflected in the item prices", () => {
    const basis = { items, total: 13.9, discounts: [{ amount: 1 }] };
    expect(receiptTotals(basis, items)).toMatchObject({ discount: 0, total: 13.9 });
  });
});

describe("isSameReceipt with printed references", () => {
  const first = { storeName: "Lidl", total: 3.5, purchaseDate: "2026-12-03", receiptNumber: "055263/01", purchaseTime: "10:07" };

  it("allows a second identical purchase proven by number and time", () => {
    expect(isSameReceipt(first, { ...first, receiptNumber: "055301/02", purchaseTime: "15:40" })).toBe(false);
  });

  it("is not fooled by one misread or cropped reference", () => {
    expect(isSameReceipt(first, { ...first, receiptNumber: "055268/01" })).toBe(true);
    expect(isSameReceipt(first, { ...first, receiptNumber: undefined, purchaseTime: undefined })).toBe(true);
    expect(isSameReceipt(first, { ...first, total: 8.5 })).toBe(true);
  });

  it("keeps different receipts apart", () => {
    expect(isSameReceipt(first, { ...first, total: 8.5, receiptNumber: "1", purchaseTime: "12:00" })).toBe(false);
  });
});
