/** An ordinary Google search for a product's price, for the user to read themselves. */

interface Searched {
  name: string;
  brand?: string;
  size?: string;
  shop?: string;
}

export function googlePriceSearch({ name, brand, size, shop }: Searched): string {
  const said = name.toLowerCase().replace(/\s+/g, "");
  const missing = (part?: string) => (part?.trim() && !said.includes(part.toLowerCase().replace(/\s+/g, "")) ? part.trim() : "");
  const words = [missing(brand), name.trim(), missing(size), shop?.trim(), "price UK"].filter(Boolean).join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(words)}`;
}
