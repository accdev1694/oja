/**
 * Display-only formatting for product names, sizes and categories.
 * Never use these for stored values.
 */
import { formatItemDisplay } from "@/convex/lib/itemNameParser";

const KEEP_LOWERCASE = new Set([
  "a", "an", "and", "at", "for", "from", "in", "of", "on", "or", "the", "to", "with",
  "x", "g", "kg", "ml", "l", "cl", "oz", "pt", "pint", "pints", "pack", "pk",
]);

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** "semi-skimmed milk" / "Semi-skimmed Milk" -> "Semi-Skimmed Milk" */
export function formatProductName(name: string): string {
  return name
    .split(" ")
    .map((word, index) => {
      // Leave mixed case ("iPhone", "McVitie's") and anything starting with a digit alone.
      if (!/^[A-Za-z][a-z'’]*(-[A-Za-z][a-z'’]*)*$/.test(word)) return word;
      if (index > 0 && KEEP_LOWERCASE.has(word)) return word;
      if (KEEP_LOWERCASE.has(word.toLowerCase()) && index === 0) return word;
      return word.split("-").map(capitalise).join("-");
    })
    .join(" ");
}

/** "6pack" -> "6 pack", "2pint" -> "2 pints" */
export function formatSizeText(text: string): string {
  return text
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:packs?|pk)\b/gi, "$1 pack")
    .replace(/\b(\d+(?:\.\d+)?)\s*pints?\b/gi, (_match, count: string) =>
      `${count} ${Number(count) === 1 ? "pint" : "pints"}`
    );
}

/** formatItemDisplay ("{size} {name}") with readable sizes and consistent casing. */
export function formatItemLabel(name: string, size?: string | null, unit?: string | null): string {
  return formatSizeText(formatItemDisplay(formatProductName(name), size, unit));
}

/** British spelling for the stored "Uncategorized" category value. */
export function displayCategory(category?: string | null): string {
  if (!category || category === "Uncategorized") return "Uncategorised";
  return category;
}
