/** Compares the size a price is for with the size on a list item. */
import { parseSize } from "./sizeUtils";

const VAGUE = ["per item", "each", "unit", "standard"];

/** The size as one label ("2 pints", "500g"), or undefined when none was given. */
export function sizeLabel(size?: string, unit?: string): string | undefined {
  const s = size?.trim();
  if (!s || VAGUE.includes(s.toLowerCase())) return undefined;
  return /^[\d.]+$/.test(s) && unit ? `${s}${unit}` : s;
}

export function isSameSize(a: string, b: string): boolean {
  const first = parseSize(a);
  const second = parseSize(b);
  if (!first || !second) {
    const plain = (v: string) => v.toLowerCase().replace(/\s+/g, "");
    return plain(a) === plain(b);
  }
  return (
    first.category === second.category &&
    Math.abs(first.normalizedValue - second.normalizedValue) <= first.normalizedValue * 0.01
  );
}

/**
 * Whether a receipt price may stand for a wanted size. A line with no size
 * counts as the item's price; a different size never does.
 */
export function sizeFit(
  size: string | undefined,
  unit: string | undefined,
  row: { size?: string; unit?: string }
): "exact" | "unsized" | "wrong" {
  const wanted = sizeLabel(size, unit);
  const given = sizeLabel(row.size, row.unit);
  if (!given) return wanted ? "unsized" : "exact";
  if (!wanted) return "unsized";
  // The same figure in another unit ("500ml" as grams) is a different size
  const plain = (u: string) => u.toLowerCase().replace(/^(pints|pt)$/, "pint").replace(/^pk$/, "pack");
  const clash = !!unit && !!row.unit && plain(unit) !== plain(row.unit) && size === row.size;
  return !clash && isSameSize(wanted, given) ? "exact" : "wrong";
}

/** Exact sizes where there are any, otherwise the lines that named none. */
export function closestSizes<T extends { size?: string; unit?: string }>(
  size: string | undefined,
  unit: string | undefined,
  rows: T[]
): T[] {
  const usable = rows.filter((row) => sizeFit(size, unit, row) !== "wrong");
  const exact = usable.filter((row) => sizeFit(size, unit, row) === "exact");
  return exact.length > 0 ? exact : usable;
}
