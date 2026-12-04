/** Spots the same grocery written two ways, e.g. "Milk (whole)" and "Whole Milk". */

// Qualifiers that do not make it a different thing to keep in the cupboard
const IGNORED = /\((?:ground|table|sliced)\)|\bsliced\b/g;
const SPELLINGS: Record<string, string> = { yoghurt: "yogurt", minced: "mince" };
const EGG_QUALIFIERS = new Set(["large", "medium", "free", "range"]);

const singular = (word: string) =>
  word.endsWith("oes") ? word.slice(0, -2) : word.replace(/([^s])s$/, "$1");

export function seedItemKey(name: string): string {
  // "Milk (whole)" reads as "whole milk". Word order otherwise counts:
  // rice pudding is not pudding rice.
  const plain = name.toLowerCase().replace(IGNORED, " ");
  const qualifiers = [...plain.matchAll(/\(([^)]*)\)/g)].map((match) => match[1]);
  let words = [...qualifiers, plain.replace(/\([^)]*\)/g, " ")]
    .join(" ")
    .split(/[^\p{L}\p{N}%]+/u)
    .filter(Boolean)
    .map((word) => SPELLINGS[word] ?? singular(word));
  if (words.includes("egg")) words = words.filter((word) => !EGG_QUALIFIERS.has(word));
  return words.join(" ") || name.toLowerCase().trim();
}

interface SeedCandidate {
  name: string;
  defaultSize?: string;
  priceSource?: string;
}
type Known = { name: string; size?: string };

/**
 * Drops items already in the pantry or repeated within one save. Curated foods
 * in the onboarding seed are hand-picked, so look-alikes among them (fresh and
 * pickled ginger) are only dropped when they are the same name.
 */
export function newPantryItems<T extends SeedCandidate>(
  items: T[],
  existing: Known[],
  isOnboardingSeed: boolean,
  isDuplicate: (name: string, size: string | undefined, other: string, otherSize: string | undefined) => boolean
): T[] {
  const accepted: Known[] = [];
  const keys = new Set<string>();
  return items.filter((item) => {
    const curated = isOnboardingSeed && item.priceSource === "default_estimate";
    const against = curated ? existing : [...existing, ...accepted];
    const key = seedItemKey(item.name);
    if (curated && keys.has(key)) return false;
    if (against.some((known) => isDuplicate(item.name, item.defaultSize, known.name, known.size))) return false;
    accepted.push({ name: item.name, size: item.defaultSize });
    keys.add(key);
    return true;
  });
}
