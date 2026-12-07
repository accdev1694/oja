/** Money is held in whole pence so that totals never drift. */

export const MAX_PENCE = 1_000_000_000; // £10 million

export function toPence(pounds: number): number {
  return Math.round(pounds * 100);
}

export function formatPence(pence: number): string {
  const sign = pence < 0 ? "-" : "";
  const abs = Math.abs(Math.round(pence));
  const pounds = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}£${pounds}.${String(abs % 100).padStart(2, "0")}`;
}

/** Reads what a person or a bank file wrote: "£1,234.50", "(4.20)", "-3". */
export function parsePence(text: string): number | undefined {
  const raw = text.trim();
  if (!raw) return undefined;
  const bracketed = /^\(.*\)$/.test(raw);
  const cleaned = raw.replace(/[£,\s()]|GBP/gi, "");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return undefined;
  const pence = toPence(Number(cleaned));
  if (Math.abs(pence) > MAX_PENCE) return undefined;
  return bracketed ? -Math.abs(pence) : pence;
}

export function assertAmount(pence: number, { allowZero = false } = {}): number {
  if (!Number.isInteger(pence) || pence < 0 || pence > MAX_PENCE || (!allowZero && pence === 0)) {
    throw new Error("Enter a valid amount");
  }
  return pence;
}

/**
 * Shares `total` across weights so that the shares add up exactly. Used where a
 * receipt's total differs from its lines (discounts, bags).
 */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const exact = weights.map((w) => (total * w) / sum);
  const shares = exact.map(Math.floor);
  let left = total - shares.reduce((a, b) => a + b, 0);
  const order = exact.map((value, i) => ({ i, rest: value - shares[i] })).sort((a, b) => b.rest - a.rest);
  for (let k = 0; left > 0; k++, left--) shares[order[k % order.length].i] += 1;
  return shares;
}
