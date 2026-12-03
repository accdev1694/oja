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
