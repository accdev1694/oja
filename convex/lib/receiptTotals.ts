/**
 * Works out what was actually paid from item lines. UK prices include VAT, and
 * some receipts take discounts off below the items.
 */

interface Line {
  totalPrice: number;
}

export interface TotalsBasis {
  /** The items and total as they were before any edit */
  items: Line[];
  total: number;
  tax?: number;
  discounts?: { amount: number }[];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const same = (a: number, b: number) => Math.abs(a - b) < 0.015;
const pence = (value: number) => Math.round(value * 100) / 100;

/**
 * Discounts are only taken off, and tax only added, when the saved receipt shows
 * that is how its numbers add up.
 */
export function receiptTotals(basis: TotalsBasis, edited: Line[]) {
  const before = sum(basis.items.map((i) => i.totalPrice));
  const discountSum = sum((basis.discounts ?? []).map((d) => d.amount));
  const discount = discountSum > 0 && same(before - discountSum, basis.total) ? discountSum : 0;
  const taxIncluded = same(before - discount, basis.total);
  const tax = taxIncluded ? 0 : basis.tax ?? 0;
  const subtotal = sum(edited.map((i) => i.totalPrice));
  return {
    subtotal: pence(subtotal),
    discount: pence(discount),
    tax: pence(tax),
    total: pence(Math.max(0, subtotal - discount + tax)),
  };
}

/**
 * Older app builds send the item sum as the total and forget the discount.
 * Returns the total to store.
 */
export function correctClientTotal(basis: TotalsBasis, edited: Line[], sent: number): number {
  const { subtotal, discount, tax, total } = receiptTotals(basis, edited);
  const forgotDiscount = discount > 0 && same(sent, subtotal + tax);
  return forgotDiscount ? total : sent;
}
