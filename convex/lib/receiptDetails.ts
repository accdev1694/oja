/** Everything on a receipt besides the shop, date, total and items. */

export type PaymentMethod = "cash" | "card" | "mixed" | "voucher" | "other";

export interface ReceiptDetails {
  purchaseTime?: string; // "HH:MM" as printed
  receiptNumber?: string;
  vatNumber?: string;
  paymentMethod?: PaymentMethod;
  amountTendered?: number;
  changeGiven?: number;
  /** VAT already included in the total, by the receipt's own rate codes */
  vatBreakdown?: { code?: string; rate: number; sales?: number; vat: number }[];
  discounts?: { description: string; amount: number }[];
}

const PAYMENT_METHODS: PaymentMethod[] = ["cash", "card", "mixed", "voucher", "other"];
const MAX_LINES = 50;

const text = (value: unknown, max = 60) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

/** Printed minus signs mean "taken off" or "handed back", so keep the size. */
function money(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value.replace(/[£,%\s]/g, "") || NaN) : value;
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) return undefined;
  const size = Math.abs(parsed);
  return size <= 100000 ? size : undefined;
}

function isCardNumber(value: string): boolean {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(digits)) return false;
  const sum = [...digits].reverse().reduce((total, char, i) => {
    const n = Number(char) * (i % 2 ? 2 : 1);
    return total + (n > 9 ? n - 9 : n);
  }, 0);
  return sum % 10 === 0;
}

/** Card details are never kept, even if the reader returns them. */
function reference(value: unknown): string | undefined {
  const found = text(value, 40);
  return found && !/[*•]|x{4}/i.test(found) && !isCardNumber(found) ? found : undefined;
}

function time(value: unknown): string | undefined {
  const match = text(value)?.match(/^([01]?\d|2[0-3]):([0-5]\d)/);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : undefined;
}

const lines = (value: unknown) =>
  (Array.isArray(value) ? value.slice(0, MAX_LINES) : []).filter(
    (line): line is Record<string, unknown> => !!line && typeof line === "object"
  );

const defined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

export function sanitizeReceiptDetails(raw: Record<string, unknown>): ReceiptDetails {
  const vatBreakdown = lines(raw.vatBreakdown).flatMap((line) => {
    const rate = money(line.rate);
    const vat = money(line.vat);
    if (rate === undefined || vat === undefined) return [];
    return [defined({ code: text(line.code, 4), rate, sales: money(line.sales), vat })];
  });
  const discounts = lines(raw.discounts).flatMap((line) => {
    const amount = money(line.amount);
    return amount ? [{ description: text(line.description) ?? "Discount", amount }] : [];
  });
  const method = text(raw.paymentMethod)?.toLowerCase();
  return defined<ReceiptDetails>({
    purchaseTime: time(raw.purchaseTime),
    receiptNumber: reference(raw.receiptNumber),
    vatNumber: reference(raw.vatNumber),
    paymentMethod: PAYMENT_METHODS.find((known) => known === method),
    amountTendered: money(raw.amountTendered),
    changeGiven: money(raw.changeGiven),
    vatBreakdown: vatBreakdown.length ? vatBreakdown : undefined,
    discounts: discounts.length ? discounts : undefined,
  });
}
