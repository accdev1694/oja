/**
 * Rough UK supermarket prices by keyword, used only when no real price exists.
 * Order matters: the first matching rule wins, so specific products come first.
 */

export interface KeywordEstimate {
  price: number;
  size: string;
  unit: string;
  category: string;
}

type Rule = [RegExp, number, string, string, string];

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
  [/\bcoconut milk\b/, 1.2, "400ml", "ml", TINNED],
  [/\b(oat|almond|soya?|rice|hazelnut|cashew)[\s-]*(milk|drink)\b/, 1.6, "1L", "L", DAIRY],
  [/\b(chocolate|crisps|biscuits?|cookies?)\b/, 1.5, "150g", "g", SNACKS],
  [/\bpeanut butter\b/, 2.0, "340g", "g", SAUCES],
  [/\b(stock|gravy)( cubes?| pots?)?\b/, 1.2, "100g", "g", "Cooking & Baking"],
  [/\bsoup\b/, 1.1, "400g", "g", TINNED],
  [/\b(tinned|canned|chopped tomatoes|baked beans|chickpeas|kidney beans)\b/, 0.8, "400g", "g", TINNED],
  [/\bice cream\b/, 3.0, "900ml", "ml", "Frozen"],
  [/\b(frozen|fish fingers?)\b/, 2.5, "500g", "g", "Frozen"],
  [/\b(toilet (roll|paper|tissue)|kitchen roll)s?\b/, 3.5, "6 pack", "pack", HOME],
  [/\b(washing|detergent|dishwasher|bleach|cleaner|softener|bin bags?)\b/, 3.0, "1L", "L", HOME],
  [/\b(shampoo|conditioner|toothpaste|deodorant|shower gel|soap)\b/, 2.0, "250ml", "ml", BEAUTY],
  [/\b(juice|squash)\b/, 1.8, "1L", "L", DRINKS],
  [/\b(coffee)\b/, 4.0, "200g", "g", DRINKS],
  [/\b(tea ?bags?|tea)\b/, 2.5, "80 pack", "pack", DRINKS],
  [/\b(cola|lemonade|water)\b/, 1.2, "2L", "L", DRINKS],
  [/\b(wine|prosecco)\b/, 7.0, "750ml", "ml", "Alcohol"],
  [/\b(beer|lager|cider)\b/, 5.0, "4 pack", "pack", "Alcohol"],
  // Fish and meat
  [/\bsalmon\b/, 4.5, "240g", "g", MEAT],
  [/\b(cod|haddock|sea ?bass|trout)\b/, 4.2, "250g", "g", MEAT],
  [/\b(prawns?|shrimps?)\b/, 3.5, "150g", "g", MEAT],
  [/\btuna\b/, 1.2, "145g", "g", TINNED],
  [/\b(mackerel|sardines?)\b/, 1.0, "125g", "g", TINNED],
  [/\bfish\b/, 3.8, "250g", "g", MEAT],
  [/\bchicken\b/, 4.5, "500g", "g", MEAT],
  [/\bsteaks?\b/, 4.0, "225g", "g", MEAT],
  [/\b(beef|mince)\b/, 3.5, "500g", "g", MEAT],
  [/\b(pork|gammon)\b/, 3.5, "500g", "g", MEAT],
  [/\blamb\b/, 6.0, "400g", "g", MEAT],
  [/\bturkey\b/, 3.8, "500g", "g", MEAT],
  [/\b(sausages?|bacon)\b/, 2.5, "300g", "g", MEAT],
  [/\bham\b/, 2.2, "125g", "g", "Chilled & Deli"],
  // Dairy
  [/\bmilk\b/, 1.15, "2 pints", "pint", DAIRY],
  [/\beggs?\b(?! noodles?)/, 2.5, "6 pack", "pack", DAIRY],
  [/\bbutter\b(?! beans?| ?nut)/, 2.0, "250g", "g", DAIRY],
  [/\b(cheese|cheddar|mozzarella)\b/, 2.8, "350g", "g", DAIRY],
  [/\byog(h)?urts?\b/, 1.5, "500g", "g", DAIRY],
  [/\bcream\b/, 1.3, "300ml", "ml", DAIRY],
  // Bakery, grains, cooking
  [/\b(bread|loaf)\b/, 1.2, "800g", "g", BAKERY],
  [/\b(bagels?|rolls?|wraps?|pitta|croissants?)\b/, 1.4, "6 pack", "pack", BAKERY],
  [/\b(cereal|granola|muesli|porridge|oats|cornflakes)\b/, 2.2, "500g", "g", "Cereals & Breakfast"],
  [/\brice\b/, 2.0, "1kg", "kg", GRAINS],
  [/\b(pasta|spaghetti|penne|fusilli)\b/, 1.0, "500g", "g", GRAINS],
  [/\bnoodles?\b/, 1.2, "300g", "g", GRAINS],
  [/\b(flour|sugar)\b/, 1.1, "1kg", "kg", "Cooking & Baking"],
  [/\boil\b/, 2.5, "1L", "L", "Cooking & Baking"],
  [/\b(ketchup|mayonnaise|mayo|sauce|pesto|vinegar|honey|jam)\b/, 1.8, "350g", "g", SAUCES],
  // Fruit and vegetables
  [/\bpotato(es)?\b/, 1.6, "2kg", "kg", PRODUCE],
  [/\b(berries|strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|grapes)\b/, 2.2, "400g", "g", PRODUCE],
  [/\b(apples?|bananas?|oranges?|pears?|onions?|carrots?|tomato(es)?|peppers?|broccoli|lettuce|cucumbers?|mushrooms?|spinach|avocados?|lemons?|garlic)\b/, 1.0, "500g", "g", PRODUCE],
];

export function matchKeywordEstimate(itemName: string): KeywordEstimate | null {
  const name = itemName.toLowerCase();
  const rule = RULES.find(([pattern]) => pattern.test(name));
  if (!rule) return null;
  const [, price, size, unit, category] = rule;
  return { price, size, unit, category };
}

/** Keep a meaningful category; otherwise infer one from the item name. */
export function resolveCategory(itemName: string, category?: string): string | undefined {
  if (category && !["uncategorized", "uncategorised", "other"].includes(category.toLowerCase())) {
    return category;
  }
  return matchKeywordEstimate(itemName)?.category ?? category;
}
