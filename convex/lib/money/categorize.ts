/** Decides which pocket a spend belongs to. */

import { CANONICAL_CATEGORIES } from "../categoryNormalizer";
import { apportion } from "./pence";

export type PocketKey =
  | "groceries" | "household" | "care" | "children" | "pets" | "eating" | "transport"
  | "bills" | "shopping" | "fun" | "health" | "other";

export interface PocketTemplate {
  key: PocketKey;
  name: string;
  icon: string;
  color: string;
  /** Receipt item categories that fall into this pocket */
  categories: string[];
}

const food = CANONICAL_CATEGORIES.filter(
  (c) => !["Health & Beauty", "Household & Cleaning", "Baby & Kids", "Pets", "Other"].includes(c)
);

export const POCKET_TEMPLATES: PocketTemplate[] = [
  { key: "groceries", name: "Groceries", icon: "cart-outline", color: "#00D4AA", categories: [...food] },
  { key: "household", name: "Household", icon: "spray-bottle", color: "#60A5FA", categories: ["Household & Cleaning"] },
  { key: "care", name: "Personal care", icon: "lotion-outline", color: "#F472B6", categories: ["Health & Beauty"] },
  { key: "children", name: "Children", icon: "baby-face-outline", color: "#FBBF24", categories: ["Baby & Kids"] },
  { key: "pets", name: "Pets", icon: "paw", color: "#A78BFA", categories: ["Pets"] },
  { key: "eating", name: "Eating out", icon: "silverware-fork-knife", color: "#FFB088", categories: [] },
  { key: "transport", name: "Transport", icon: "bus", color: "#38BDF8", categories: [] },
  { key: "bills", name: "Bills & home", icon: "home-lightning-bolt-outline", color: "#94A3B8", categories: [] },
  { key: "shopping", name: "Shopping", icon: "shopping-outline", color: "#C084FC", categories: [] },
  { key: "fun", name: "Fun & leisure", icon: "party-popper", color: "#FB7185", categories: [] },
  { key: "health", name: "Health", icon: "heart-pulse", color: "#4ADE80", categories: [] },
  { key: "other", name: "Everything else", icon: "dots-horizontal-circle-outline", color: "#9CA3AF", categories: ["Other"] },
];

/** First match wins, so the narrower names come first. */
const MERCHANTS: [RegExp, PocketKey][] = [
  [/uber\s*\*?\s*eats|deliveroo|just\s*eat|mcdonald|kfc|nando|greggs|pret\b|starbucks|costa|caffe nero|domino|pizza|restaurant|takeaway|wetherspoon/, "eating"],
  [/tesco (petrol|pfs)|sainsbury.*petrol|asda.*(petrol|fuel)|shell\b|esso\b|\bbp\b|texaco/, "transport"],
  [/tesco|sainsbury|asda|aldi|lidl|morrisons|waitrose|co-?op|iceland|ocado|m&s (simply )?food|marks.*spencer.*food|farmfoods|costcutter|londis|spar\b|nisa/, "groceries"],
  [/\btfl\b|trainline|national rail|\buber\b|bolt\b|stagecoach|arriva|first bus|avanti|lner|gwr\b|parking|ringgo|dvla|ulez/, "transport"],
  [/octopus|british gas|e\.?on\b|edf\b|ovo\b|thames water|water\b|council tax|\brent\b|mortgage|virgin media|\bsky\b|\bbt\b|vodafone|\bee\b|o2\b|three\b|giffgaff|tv licen|insurance|broadband/, "bills"],
  [/netflix|spotify|disney|prime video|youtube|cinema|odeon|vue\b|steam|playstation|xbox|gym|puregym|ticketmaster|bet365|lottery/, "fun"],
  [/boots|superdrug|pharmacy|chemist|dentist|optician|specsavers|\bnhs\b/, "health"],
  [/pets at home|\bvet/, "pets"],
  [/mothercare|nursery|childcare|smyths/, "children"],
  [/amazon|argos|ebay|currys|primark|next\b|h&m|zara|asos|john lewis|ikea|b&m|home bargains|wilko|b&q|screwfix/, "shopping"],
];

/** The part of a bank line that names who was paid, steady from month to month. */
export function merchantKey(description: string): string {
  return description
    .toLowerCase()
    .replace(/\b(card payment|contactless|direct debit|faster payment|bank transfer|pos|visa|purchase)\b/g, " ")
    .replace(/\b(on )?\d{1,2}[ /-](\d{1,2}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)([ /-]\d{2,4})?\b/g, " ")
    .replace(/\b[a-z]*\d{3,}[a-z0-9]*\b/g, " ")
    .replace(/[^a-z0-9&*.' -]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
}

export function guessPocketKey(merchant: string): PocketKey | undefined {
  const name = merchant.toLowerCase();
  return MERCHANTS.find(([pattern]) => pattern.test(name))?.[1];
}

export interface Choosable {
  _id: string;
  templateKey?: string;
  categories: string[];
}

export interface Rule {
  merchantKey: string;
  pocketId: string;
}

/** The user's own earlier choice beats the built-in guess. */
export function choosePocket<P extends Choosable>(merchant: string, pockets: P[], rules: Rule[]): P | undefined {
  const key = merchantKey(merchant);
  const learned = key ? rules.find((r) => r.merchantKey === key) : undefined;
  const taught = learned && pockets.find((p) => p._id === learned.pocketId);
  if (taught) return taught;
  const guess = guessPocketKey(merchant);
  return guess ? pockets.find((p) => p.templateKey === guess) : undefined;
}

export interface Part {
  pocketId?: string;
  pence: number;
}

/**
 * Splits one till total across pockets by what was on the receipt. A bank only
 * sees "Tesco £63"; the lines say how much of it was food.
 */
export function splitByItems<P extends Choosable>(
  totalPence: number,
  items: { category?: string; totalPrice: number }[],
  pockets: P[],
  fallback?: P
): Part[] {
  const weights = new Map<string, number>();
  for (const item of items) {
    if (!(item.totalPrice > 0)) continue;
    const pocket = (item.category && pockets.find((p) => p.categories.includes(item.category!))) || fallback;
    const id = pocket?._id ?? "";
    weights.set(id, (weights.get(id) ?? 0) + Math.round(item.totalPrice * 100));
  }
  if (weights.size === 0) return [{ pocketId: fallback?._id, pence: totalPence }];
  const ids = [...weights.keys()];
  const shares = apportion(totalPence, ids.map((id) => weights.get(id)!));
  return ids.map((id, i) => ({ pocketId: id || undefined, pence: shares[i] })).filter((part) => part.pence > 0);
}
