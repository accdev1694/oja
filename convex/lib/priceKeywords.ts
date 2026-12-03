/**
 * Rough UK supermarket prices by keyword, used only when no real price exists.
 * Order matters: the first matching rule wins, so specific products come first.
 * Sizes are never invented, apart from the seven staples that always had one.
 */

export interface KeywordEstimate {
  price: number;
  category: string;
  /** Only for the seven staples with an assumed size, when named outright */
  size?: string;
  unit?: string;
}

/** word that must appear, assumed size, unit */
type Staple = [string, string, string];
type Rule = [RegExp, number, string, Staple?];

const DAIRY = "Dairy & Eggs";
const MEAT = "Meat & Seafood";
const PRODUCE = "Fruits & Vegetables";
const BAKERY = "Bread & Bakery";
const GRAINS = "Rice, Pasta & Grains";
const TINNED = "Tinned & Canned";
const DRINKS = "Drinks";
const SNACKS = "Snacks & Sweets";
const HOME = "Household & Cleaning";
const BEAUTY = "Health & Beauty";
const SAUCES = "Condiments & Sauces";

const RULES: Rule[] = [
  // Compound names that contain another keyword
  [/\bcoconut milk\b/, 1.2, TINNED],
  [/\b(oat|almond|soya?|rice|hazelnut|cashew)[\s-]*(milk|drink)\b/, 1.6, DAIRY],
  [/\b(chocolate|crisps|biscuits?|cookies?)\b/, 1.5, SNACKS],
  [/\bpeanut butter\b/, 2.0, SAUCES],
  [/\b(stock|gravy)( cubes?| pots?)?\b/, 1.2, "Cooking & Baking"],
  [/\bsoup\b/, 1.1, TINNED],
  [/\b(tinned|canned|chopped tomatoes|baked beans|chickpeas|kidney beans)\b/, 0.8, TINNED],
  [/\bice cream\b/, 3.0, "Frozen"],
  [/\b(frozen|fish fingers?)\b/, 2.5, "Frozen"],
  [/\b(toilet (roll|paper|tissue)|kitchen roll)s?\b/, 3.5, HOME],
  [/\b(washing|detergent|dishwasher|bleach|cleaner|softener|bin bags?)\b/, 3.0, HOME],
  [/\b(shampoo|conditioner|toothpaste|deodorant|shower gel|soap)\b/, 2.0, BEAUTY],
  [/\b(juice|squash)\b/, 1.8, DRINKS],
  [/\b(coffee)\b/, 4.0, DRINKS],
  [/\b(tea ?bags?|tea)\b/, 2.5, DRINKS],
  [/\b(cola|lemonade|water)\b/, 1.2, DRINKS],
  [/\b(wine|prosecco)\b/, 7.0, "Alcohol"],
  [/\b(beer|lager|cider)\b/, 5.0, "Alcohol"],
  // Fish and meat
  [/\bsalmon\b/, 4.5, MEAT],
  [/\b(cod|haddock|sea ?bass|trout)\b/, 4.2, MEAT],
  [/\b(prawns?|shrimps?)\b/, 3.5, MEAT],
  [/\btuna\b/, 1.2, TINNED],
  [/\b(mackerel|sardines?)\b/, 1.0, TINNED],
  [/\bfish\b/, 3.8, MEAT],
  [/\bchicken\b/, 4.5, MEAT, ["chicken", "500g", "g"]],
  [/\bsteaks?\b/, 4.0, MEAT],
  [/\b(beef|mince)\b/, 3.5, MEAT],
  [/\b(pork|gammon)\b/, 3.5, MEAT],
  [/\blamb\b/, 6.0, MEAT],
  [/\bturkey\b/, 3.8, MEAT],
  [/\b(sausages?|bacon)\b/, 2.5, MEAT],
  [/\bham\b/, 2.2, "Chilled & Deli"],
  // Dairy
  [/\bmilk\b/, 1.15, DAIRY, ["milk", "2 pints", "pint"]],
  [/\beggs?\b(?! noodles?)/, 2.5, DAIRY, ["egg", "6 pack", "pack"]],
  [/\bbutter\b(?! beans?| ?nut)/, 2.0, DAIRY, ["butter", "250g", "g"]],
  [/\b(cheese|cheddar|mozzarella)\b/, 2.8, DAIRY],
  [/\byog(h)?urts?\b/, 1.5, DAIRY],
  [/\bcream\b/, 1.3, DAIRY],
  // Bakery, grains, cooking
  [/\b(bread|loaf)\b/, 1.2, BAKERY, ["bread", "800g", "g"]],
  [/\b(bagels?|rolls?|wraps?|pitta|croissants?)\b/, 1.4, BAKERY],
  [/\b(cereal|granola|muesli|porridge|oats|cornflakes)\b/, 2.2, "Cereals & Breakfast"],
  [/\brice\b/, 2.0, GRAINS, ["rice", "1kg", "kg"]],
  [/\b(pasta|spaghetti|penne|fusilli)\b/, 1.0, GRAINS, ["pasta", "500g", "g"]],
  [/\bnoodles?\b/, 1.2, GRAINS],
  [/\b(flour|sugar)\b/, 1.1, "Cooking & Baking"],
  [/\boil\b/, 2.5, "Cooking & Baking"],
  [/\b(ketchup|mayonnaise|mayo|sauce|pesto|vinegar|honey|jam)\b/, 1.8, SAUCES],
  // Fruit and vegetables
  [/\bpotato(es)?\b/, 1.6, PRODUCE],
  [/\b(berries|strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|grapes)\b/, 2.2, PRODUCE],
  [/\b(apples?|bananas?|oranges?|pears?|onions?|carrots?|tomato(es)?|peppers?|broccoli|lettuce|cucumbers?|mushrooms?|spinach|avocados?|lemons?|garlic)\b/, 1.0, PRODUCE],
];

export function matchKeywordEstimate(itemName: string): KeywordEstimate | null {
  const name = itemName.toLowerCase();
  const rule = RULES.find(([pattern]) => pattern.test(name));
  if (!rule) return null;
  const [, price, category, staple] = rule;
  if (!staple || !name.includes(staple[0])) return { price, category };
  return { price, category, size: staple[1], unit: staple[2] };
}

/** Keep a meaningful category; otherwise infer one from the item name. */
export function resolveCategory(itemName: string, category?: string): string | undefined {
  if (category && !["uncategorized", "uncategorised", "other"].includes(category.toLowerCase())) {
    return category;
  }
  return matchKeywordEstimate(itemName)?.category ?? category;
}
