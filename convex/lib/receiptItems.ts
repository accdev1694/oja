import { normalizeCategory } from "./categoryNormalizer";
/** Makes AI-read receipt lines safe for receipts.create, which rejects null. */

export interface ParsedReceiptItem {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  category?: string;
  size?: string;
  unit?: string;
  confidence?: number;
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

function amount(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value.replace(/[£,\s]/g, "") || NaN) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : undefined;
}

/** Pockets and the pantry match on the canonical names only. */
const knownCategory = (value?: string) => (value ? normalizeCategory(value) : undefined);

export function sanitizeReceiptItems(raw: unknown[]): ParsedReceiptItem[] {
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const name = text(item.name);
    if (!name) return [];
    const quantity = amount(item.quantity) || 1;
    const unit = amount(item.unitPrice);
    const total = amount(item.totalPrice);
    // A printed rate (e.g. £2.40/kg) can be read as the price: for one item the line total is what was paid.
    const isRate = quantity === 1 && unit !== undefined && total !== undefined && total > 0 && unit > total + 0.01;
    const unitPrice = isRate ? total : unit ?? (total ?? 0) / quantity;
    const optional = {
      category: knownCategory(text(item.category)),
      size: text(item.size),
      unit: text(item.unit),
      confidence: amount(item.confidence),
    };
    return [{
      name,
      quantity,
      unitPrice,
      totalPrice: total ?? unitPrice * quantity,
      ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
    }];
  });
}

// Limits enforced by validateReceiptInput in receipts/core.ts
const MAX_TEXT = 500;
const MAX_AMOUNT = 100000;

const bounded = (value: unknown) => {
  const parsed = amount(value);
  return parsed !== undefined && parsed >= 0 && parsed <= MAX_AMOUNT ? parsed : undefined;
};

/** The same for the store, date and money fields around the items. */
export function sanitizeReceiptHeader(raw: Record<string, unknown>) {
  const total = bounded(raw.total) ?? 0;
  const date = text(raw.purchaseDate);
  // UK till prices already include VAT. The app adds "tax" on top of the items,
  // so report none. A date that could not be read stays empty: it earns nothing.
  return {
    storeName: text(raw.storeName)?.slice(0, MAX_TEXT) ?? "Unknown Store",
    storeAddress: text(raw.storeAddress)?.slice(0, MAX_TEXT) ?? "",
    purchaseDate: date && !Number.isNaN(Date.parse(date)) ? date : "",
    total,
    subtotal: total,
    tax: 0,
  };
}
