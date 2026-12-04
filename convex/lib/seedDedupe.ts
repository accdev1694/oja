/** Spots the same grocery written two ways, e.g. "Milk (whole)" and "Whole Milk". */

// Qualifiers that do not make it a different thing to keep in the cupboard
const IGNORED = /\((?:ground|table|sliced)\)|\bsliced\b/g;
const SPELLINGS: Record<string, string> = { yoghurt: "yogurt", minced: "mince" };
const EGG_QUALIFIERS = new Set(["large", "medium", "free", "range"]);

const singular = (word: string) =>
  word.endsWith("oes") ? word.slice(0, -2) : word.replace(/([^s])s$/, "$1");

export function seedItemKey(name: string): string {
  let words = name
    .toLowerCase()
    .replace(IGNORED, " ")
    .split(/[^\p{L}\p{N}%]+/u)
    .filter(Boolean)
    .map((word) => SPELLINGS[word] ?? singular(word));
  if (words.includes("egg")) words = words.filter((word) => !EGG_QUALIFIERS.has(word));
  return words.sort().join(" ") || name.toLowerCase().trim();
}
