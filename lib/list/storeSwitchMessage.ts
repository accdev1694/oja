/** What the list screen says after the header store switch reprices a list. */

export interface RepriceSummary {
  updated: number;
  total: number;
  withoutPriceData: number;
  sizesChanged?: number;
}

const items = (n: number) => `${n} item${n !== 1 ? "s" : ""}`;

export function storeSwitchMessage(
  storeName: string,
  { updated, total, withoutPriceData, sizesChanged = 0 }: RepriceSummary
): { tone: "success" | "info"; title: string; body: string } {
  const resized = sizesChanged > 0 ? ` ${items(sizesChanged)} moved to the closest size.` : "";
  if (updated > 0) {
    const missing = withoutPriceData > 0 ? ` No price data there yet for ${items(withoutPriceData)}.` : "";
    return {
      tone: "success",
      title: `Switched to ${storeName}`,
      body: `${updated} price${updated !== 1 ? "s" : ""} changed.${resized}${missing}`,
    };
  }
  if (total > 0 && withoutPriceData > 0) {
    return {
      tone: "info",
      title: `No price data for ${storeName} yet`,
      body: `No prices changed. We don't have price data there yet for ${items(withoutPriceData)}.`,
    };
  }
  return { tone: "info", title: `Switched to ${storeName}`, body: `No prices changed.${resized}` };
}
