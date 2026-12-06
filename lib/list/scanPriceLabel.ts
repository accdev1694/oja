/** What the price on a scanned product is, given what has been edited on screen. */

import type { ListPriceSource, ScanPriceSource } from "@/convex/lib/priceSource";

interface Read {
  name: string;
  brand?: string;
  size?: string;
  estimatedPrice?: number;
  priceSource?: ScanPriceSource;
}

interface Edited {
  name: string;
  brand: string;
  size: string;
  price: string;
  /** The user has typed in the price box, even if they typed the same figure */
  typed?: boolean;
}

export function editedPriceSource(read: Read, edited: Edited): ListPriceSource | undefined {
  const price = parseFloat(edited.price);
  if (isNaN(price)) return undefined;
  if (edited.typed || price.toFixed(2) !== read.estimatedPrice?.toFixed(2)) return "manual";
  // A paid price belongs to the product as it was read
  const same =
    edited.name.trim() === read.name.trim() &&
    edited.brand.trim() === (read.brand ?? "").trim() &&
    edited.size.trim() === (read.size ?? "").trim();
  return same ? (read.priceSource ?? "ai") : "ai";
}

const LABELS: Record<ListPriceSource, string> = {
  personal: "From your receipt",
  crowdsourced: "From other shoppers' prices",
  ai: "Estimate",
  manual: "Typed price",
};

export const scanPriceLabel = (source: ListPriceSource | undefined) => (source ? LABELS[source] : null);
