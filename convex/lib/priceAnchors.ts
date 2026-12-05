/**
 * Prices from real evidence (receipts, Open Prices), ranked by how close it is to
 * the product, size, shop and area being priced. The AI is only asked when this
 * has nothing close, and its answer is held to what the evidence allows.
 */

import { parseSize } from "./sizeUtils";
import { isSameSize, sizeLabel } from "./sameSize";
import { productWords } from "./productWords";

export interface Evidence {
  price: number;
  itemName: string;
  size?: string;
  unit?: string;
  storeId?: string;
  region?: string;
  date: number;
  source: "own" | "shared" | "open";
  /** Receipts behind the price, where one row stands for several */
  reports?: number;
}

export interface Target {
  name: string;
  size?: string;
  storeId?: string;
  region?: string;
}

export type Basis = "same_shop" | "same_size" | "other_size";

export interface Anchor {
  price: number;
  basis: Basis;
  /** Whose prices it came from; "own" only when all of them are yours */
  source: Evidence["source"];
  /** 0-1: how closely the evidence matches what is being priced */
  confidence: number;
  count: number;
  /** Trusted ahead of any AI answer */
  firm: boolean;
  /** The pack priced, when none was asked for */
  size?: string;
  low: number;
  high: number;
}

const DAY = 86_400_000;
const MAX_AGE = 365 * DAY;
/** Older than this, a price is only a fallback */
const FRESH_AGE = 90 * DAY;
/** What you paid at this shop yourself stays good for longer */
const OWN_FRESH_AGE = 180 * DAY;
const STALE_TRUST = 0.7;
/** The tiers from here on are for another pack size */
const OTHER_SIZE_TIER = 5;
/** Beyond this, a price per gram or litre says too little about another pack */
const SCALE_LIMIT = 2;
const NEWEST = 5;

/** The letters that start a postcode: "SW1A 1AA" and "SW9" are both "SW". */
export const area = (region?: string) => {
  const letters = region?.trim().toUpperCase().match(/^([A-Z]{1,2})(?=\d|$)/)?.[1];
  return letters === "UK" || letters === "GB" ? undefined : letters;
};

interface Weighed extends Evidence {
  adjusted: number;
  tier: number;
}

const TIERS: { confidence: number; basis: Basis }[] = [
  { confidence: 0.95, basis: "same_shop" }, // your own receipt, this shop and size
  { confidence: 0.85, basis: "same_shop" }, // this shop, size and area
  { confidence: 0.75, basis: "same_shop" }, // this shop and size
  { confidence: 0.65, basis: "same_size" }, // this size in your area, or on your own receipt
  { confidence: 0.55, basis: "same_size" }, // this size elsewhere
  { confidence: 0.45, basis: "other_size" }, // another size, this shop
  { confidence: 0.35, basis: "other_size" }, // another size elsewhere
];

/** Which tier a row belongs to, with its price brought to the wanted size. */
function weigh(target: Target, row: Evidence): Weighed | undefined {
  const wanted = target.size;
  const given = sizeLabel(row.size, row.unit);
  const shop = !!target.storeId && row.storeId === target.storeId;
  const nearby = !!area(target.region) && area(row.region) === area(target.region);
  const anyShop = !target.storeId;

  if (!wanted || (given && isSameSize(wanted, given))) {
    const tier = (shop || anyShop) && row.source === "own" ? 0 : shop && nearby ? 1 : shop ? 2 : nearby || row.source === "own" ? 3 : 4;
    return { ...row, adjusted: row.price, tier };
  }
  const to = parseSize(wanted);
  const from = given ? parseSize(given) : null;
  if (!to || !from || to.category !== from.category) return undefined;
  const ratio = to.normalizedValue / from.normalizedValue;
  if (!(ratio <= SCALE_LIMIT && ratio >= 1 / SCALE_LIMIT)) return undefined;
  return { ...row, adjusted: row.price * ratio, tier: shop ? 5 : 6 };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const pence = (value: number) => Math.round(value * 100) / 100;

/** The size most rows share, the newest winning a tie. Rows arrive newest first. */
function commonSize(rows: Evidence[]) {
  const counts = new Map<string | undefined, number>();
  for (const row of rows) {
    const size = sizeLabel(row.size, row.unit);
    counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Same words in any order, with or without the brand, and nothing more or less. */
export function isEvidenceFor(name: string, row: { itemName: string; brand?: string }) {
  const wanted = productWords(name);
  if (!wanted) return false;
  return productWords(row.itemName) === wanted || (!!row.brand && productWords(`${row.itemName} ${row.brand}`) === wanted);
}

/** The best price the evidence supports, or undefined when none of it applies. */
export function anchorPrice(target: Target, rows: Evidence[], now = Date.now()): Anchor | undefined {
  const usable = rows
    .filter((row) => row.price > 0 && now - row.date <= MAX_AGE)
    .flatMap((row) => weigh(target, row) ?? []);
  if (usable.length === 0) return undefined;

  // The right pack comes before another, then a recent price before an old one, then closeness
  const yourShop = (row: Weighed) => row.source === "own" && (!target.storeId || row.storeId === target.storeId);
  const old = (row: Weighed) => now - row.date > (yourShop(row) ? OWN_FRESH_AGE : FRESH_AGE);
  const rank = (row: Weighed) => (row.tier >= OTHER_SIZE_TIER ? 2 : 0) + (old(row) ? 1 : 0);
  const group = Math.min(...usable.map(rank));
  const grouped = usable.filter((row) => rank(row) === group);
  const stale = group % 2 === 1;
  const tier = Math.min(...grouped.map((row) => row.tier));
  const closest = grouped.filter((row) => row.tier === tier).sort((a, b) => b.date - a.date);
  // With no size asked for, price one pack size, the one seen most, not a blend
  const size = target.size ? undefined : commonSize(closest);
  const best = closest.filter((row) => target.size || sizeLabel(row.size, row.unit) === size).slice(0, NEWEST);
  const basis = TIERS[tier].basis;
  // One sighting at some other shop could be a typo or the wrong product
  const firm = !stale && basis !== "other_size" && (tier <= 2 || best.length > 1 || (best[0].reports ?? 1) > 1 || best[0].source === "own");
  const all = usable.map((row) => row.adjusted);
  return {
    price: pence(median(best.map((row) => row.adjusted))),
    basis,
    source: best.every((row) => row.source === "own") ? "own" : (best.find((row) => row.source !== "own")?.source ?? "own"),
    firm,
    size,
    confidence: TIERS[tier].confidence * (stale ? STALE_TRUST : 1),
    count: best.length,
    low: pence(Math.min(...all)),
    high: pence(Math.max(...all)),
  };
}

/** A price for this exact product and size, trusted ahead of any AI answer. */
export const isFirm = (anchor?: Anchor) => !!anchor?.firm;

const FLOOR = 0.05;
const CEILING = 200;
const DRIFT = 2;

/**
 * An AI price worth using. Nonsense is dropped, and where evidence exists the
 * answer may not stray beyond double or half of it.
 */
export function boundedGuess(guess: unknown, anchor?: Anchor): number | undefined {
  if (anchor && isFirm(anchor)) return anchor.price;
  const price = typeof guess === "number" && Number.isFinite(guess) && guess >= FLOOR && guess <= CEILING ? pence(guess) : undefined;
  if (!anchor) return price;
  if (price === undefined || price > anchor.high * DRIFT || price < anchor.low / DRIFT) return anchor.price;
  return price;
}

/** Real prices written out for the AI, newest first. */
export function evidenceLines(rows: Evidence[], now = Date.now()): string[] {
  return [...rows]
    .filter((row) => row.price > 0 && now - row.date <= MAX_AGE)
    .sort((a, b) => b.date - a.date)
    .slice(0, 8)
    .map((row) => {
      const parts = [sizeLabel(row.size, row.unit), row.storeId, area(row.region), `${Math.max(0, Math.round((now - row.date) / DAY))} days ago`];
      return `- £${row.price.toFixed(2)} ${row.itemName} (${parts.filter(Boolean).join(", ")})`;
    });
}
