/** The question asked when no real price settles it. */

export interface PriceQuestion {
  itemName: string;
  size?: string;
  store?: string;
  region?: string;
  /** Real prices for this product, newest first */
  evidence: string[];
  today?: Date;
}

export function pricePrompt({ itemName, size, store, region, evidence, today = new Date() }: PriceQuestion): string {
  const where = [store ? `at ${store}` : "at a mainstream UK supermarket", region ? `in postcode area ${region}` : "in the UK"].join(" ");
  const known = evidence.length
    ? `\nReal prices recently paid for this product:\n${evidence.join("\n")}\nStart from these. Allow for the size and shop being priced, and prefer the newest.\n`
    : "";
  const sized = size
    ? `\nThe price must be for exactly this size: ${size}. Also return "defaultSize" and "defaultUnit" for the size you priced.`
    : "";
  return `Today is ${today.toISOString().slice(0, 10)}. Estimate the current shelf price in GBP of one "${itemName}" ${where}.
Price one pack or item without loyalty-card or multi-buy discounts. Unless a brand is named, price the shop's standard own-label product.
Allow for this shop's usual price level: discounters are cheaper than premium grocers and small convenience stores.${known}${sized}
Also give the category and the common sizes sold.
Return ONLY valid JSON with these fields: "name", "normalizedName", "category", "estimatedPrice" (number), "hasVariants" (boolean), "variants" (array of {"variantName", "size", "unit", "estimatedPrice"}).`;
}
