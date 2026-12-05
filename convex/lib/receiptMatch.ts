/** Decides whether two scans are of the same paper receipt, led by the number printed on it. */

import { normalizeStoreName } from "./storeNormalizer";

export interface ReceiptIdentity {
  receiptNumber?: string;
  purchaseTime?: string;
  storeName?: string;
  total?: number;
  purchaseDate?: string | number;
}

/** "possible" is saved like any receipt but cannot earn points. */
export type ReceiptVerdict = "same" | "possible" | "different";

const storeKey = (name?: string) =>
  normalizeStoreName(name ?? "") ?? (name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const dayKey = (date: string | number) => new Date(date).toISOString().slice(0, 10);

/** A printed number without its spacing and punctuation, which vary between reads. */
export const numberKey = (value?: string) => value?.toLowerCase().replace(/[^a-z0-9]/g, "") || undefined;

/** True or false when both receipts show the value, otherwise unknown. */
const matches = (a?: string, b?: string) => (a && b ? a === b : undefined);

export function compareReceipts(saved: ReceiptIdentity, scan: ReceiptIdentity): ReceiptVerdict {
  if (storeKey(saved.storeName) !== storeKey(scan.storeName)) return "different";
  const number = matches(numberKey(saved.receiptNumber), numberKey(scan.receiptNumber));
  const time = matches(saved.purchaseTime, scan.purchaseTime);
  const sameTotal = !!saved.total && !!scan.total && Math.abs(saved.total - scan.total) < 0.01;
  const sameDay =
    !!saved.purchaseDate && !!scan.purchaseDate && dayKey(saved.purchaseDate) === dayKey(scan.purchaseDate);

  if (number) {
    // Tills can repeat numbers, so a different time and total together mean another purchase
    if (sameDay) return time === false && !sameTotal ? "different" : "same";
    // On another date, only an exact time and total show the date was misread
    return time && sameTotal ? "same" : "different";
  }
  if (!sameDay || !sameTotal) return "different";
  // Numbers that differ prove two receipts only with different times; otherwise one may be misread
  if (number === false) return time === false ? "different" : "possible";
  if (time !== false) return "same";
  // A number is missing on one side. A new numbered scan is kept, but is not clear enough
  // to earn again; one without a number earns nothing anyway
  return scan.receiptNumber ? "possible" : "different";
}
