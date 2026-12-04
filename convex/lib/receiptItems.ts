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

export function sanitizeReceiptItems(raw: unknown[]): ParsedReceiptItem[] {
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const name = text(item.name);
    if (!name) return [];
    const quantity = amount(item.quantity) || 1;
    const unit = amount(item.unitPrice);
    const total = amount(item.totalPrice);
    const unitPrice = unit ?? (total ?? 0) / quantity;
    const optional = {
      category: text(item.category),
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
