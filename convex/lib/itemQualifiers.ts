/**
 * Product qualifiers: words that make two similarly spelled names different
 * products ("oat milk" vs "whole milk"). Typos of longer qualifiers still count.
 */

/** Adding or removing one of these changes the product ("oat milk" vs "milk"). */
const SOURCE_WORDS = [
  "oat", "almond", "soy", "soya", "coconut", "rice", "goat", "hazelnut",
  "cashew", "vegan", "decaf",
];

/** Mutually exclusive within a group; a name with none of them is compatible. */
const VARIETY_GROUPS: string[][] = [
  ["whole", "skimmed", "semiskimmed"],
  ["white", "brown", "wholemeal", "wholegrain"],
  ["salted", "unsalted"],
  ["chicken", "beef", "pork", "lamb", "turkey", "salmon", "tuna", "cod"],
  ["plain", "selfraising"],
  ["red", "green", "yellow"],
];

const KNOWN_WORDS = [...SOURCE_WORDS, ...VARIETY_GROUPS.flat()];

/** True when the two words differ by at most one inserted, removed or swapped letter. */
function isOneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const restA = a.slice(i + (a.length >= b.length ? 1 : 0));
  const restB = b.slice(i + (b.length >= a.length ? 1 : 0));
  return restA === restB;
}

function toKnownWord(token: string): string | null {
  const singular = token.endsWith("s") ? token.slice(0, -1) : token;
  for (const word of [token, singular]) {
    if (word === "soya") return "soy";
    if (KNOWN_WORDS.includes(word)) return word;
  }
  if (token.length < 5) return null;
  // Typo tolerance for longer words only: short ones ("oat"/"goat") are too close.
  return (
    KNOWN_WORDS.find((w) => w.length >= 5 && w[0] === token[0] && isOneEditApart(token, w)) ?? null
  );
}

export function extractQualifiers(name: string): Set<string> {
  const joined = name
    .toLowerCase()
    .replace(/\bsemi[\s-]*(?=sk)/g, "semi")
    .replace(/\bself[\s-]+raising\b/g, "selfraising")
    .replace(/\bwhole[\s-]+(meal|grain)\b/g, "whole$1");
  const found = new Set<string>();
  for (const token of joined.split(/[^a-z]+/)) {
    if (!token) continue;
    const word = token.startsWith("semisk") ? "semiskimmed" : toKnownWord(token);
    if (word) found.add(word);
  }
  return found;
}

function groupConflict(a: Set<string>, b: Set<string>): boolean {
  return VARIETY_GROUPS.some((group) => {
    const inA = group.filter((w) => a.has(w));
    const inB = group.filter((w) => b.has(w));
    return inA.length > 0 && inB.length > 0 && !inA.some((w) => inB.includes(w));
  });
}

/** For duplicate detection: are these two names definitely different products? */
export function hasQualifierConflict(name1: string, name2: string): boolean {
  const a = extractQualifiers(name1);
  const b = extractQualifiers(name2);
  if (SOURCE_WORDS.some((w) => a.has(w) !== b.has(w))) return true;
  return groupConflict(a, b);
}

/**
 * For search suggestions: stricter on what was typed than on what was not.
 * Typing "milk" may list "Oat Milk"; typing "oat milk" never lists "Whole Milk".
 */
export function conflictsWithQuery(query: string, candidate: string): boolean {
  const typed = extractQualifiers(query);
  const other = extractQualifiers(candidate);
  if (SOURCE_WORDS.some((w) => typed.has(w) && !other.has(w))) return true;
  return groupConflict(typed, other);
}
