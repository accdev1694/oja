/** Compares product names written in different word orders. */

import { normalizeItemName } from "./fuzzyMatch";

// Receipt names often start with the printed size, which is compared on its own.
// Pack counts stay as words: a 4pk is not a single item
export const SIZE_IN_NAME = /\b\d+(\.\d+)?\s?(ml|cl|l|g|kg|oz|pt|pints?)\b/gi;

/** The name's words, sizes left out, in a fixed order. */
export const productWords = (text: string) =>
  [...new Set(text.replace(SIZE_IN_NAME, " ").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(normalizeItemName))]
    .sort()
    .join(" ");
