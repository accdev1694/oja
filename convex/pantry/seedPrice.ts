import { getCuisineFoods } from "../lib/cuisineFoods";

let hardcoded: Map<string, number> | null = null;

/**
 * Honest label for an onboarding seed price: "default_estimate" when it is one
 * of the built-in starter prices, "ai_estimate" otherwise.
 */
export function seedPriceSource(name: string, price: number): "default_estimate" | "ai_estimate" {
  if (!hardcoded) {
    hardcoded = new Map();
    for (const item of getCuisineFoods(ALL_CUISINES, 10000)) {
      if (item.estimatedPrice !== undefined) {
        hardcoded.set(item.name.toLowerCase().trim(), item.estimatedPrice);
      }
    }
  }
  return hardcoded.get(name.toLowerCase().trim()) === price ? "default_estimate" : "ai_estimate";
}

const ALL_CUISINES = [
  "british", "west-african", "east-african", "southern-african", "north-african",
  "caribbean", "south-asian", "chinese", "japanese", "korean", "southeast-asian",
  "middle-eastern", "turkish", "mediterranean", "french", "eastern-european", "latin-american",
];
