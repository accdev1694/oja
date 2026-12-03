/** Size/price fields of the add-items bar: what a suggestion filled vs what the user typed. */
import type { ItemSuggestion } from "@/hooks/useItemSuggestions";
import { levenshteinDistance } from "@/convex/lib/fuzzyMatch";

export interface PrefillState {
  suggestion: ItemSuggestion | null;
  size: string;
  price: string;
  sizeTyped: boolean;
  priceTyped: boolean;
}

export const EMPTY_PREFILL: PrefillState = {
  suggestion: null, size: "", price: "", sizeTyped: false, priceTyped: false,
};

export function typeSize(state: PrefillState, size: string): PrefillState {
  return { ...state, size, sizeTyped: size !== "" };
}

export function typePrice(state: PrefillState, price: string): PrefillState {
  return { ...state, price, priceTyped: price !== "" };
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * True when every typed word appears in the name (as a prefix, plural or one
 * typo), so "milk" covers "Whole Milk" but "oat milk" does not cover "Porridge Oats".
 */
export function coversTerm(term: string, name: string): boolean {
  const nameWords = words(name);
  return words(term).every((typed) =>
    nameWords.some(
      (word) =>
        word.startsWith(typed) || typed === `${word}s` ||
        (typed.length >= 4 && levenshteinDistance(typed, word) <= 1)
    )
  );
}

/** The user tapped a suggestion: its values replace everything. */
export function pickSuggestion(suggestion: ItemSuggestion): PrefillState {
  return {
    suggestion,
    size: suggestion.size ?? "",
    price: suggestion.estimatedPrice != null ? suggestion.estimatedPrice.toFixed(2) : "",
    sizeTyped: false,
    priceTyped: false,
  };
}

/** The top search match: fills only what the user has not typed. */
export function autoFill(state: PrefillState, suggestion: ItemSuggestion): PrefillState {
  const filled = pickSuggestion(suggestion);
  return {
    suggestion,
    size: state.sizeTyped ? state.size : filled.size,
    price: state.priceTyped ? state.price : filled.price,
    sizeTyped: state.sizeTyped,
    priceTyped: state.priceTyped,
  };
}

/** The name changed or nothing matched: drop the previous suggestion's values. */
export function clearPrefill(state: PrefillState): PrefillState {
  return {
    ...state,
    suggestion: null,
    size: state.sizeTyped ? state.size : "",
    price: state.priceTyped ? state.price : "",
  };
}
