import { useCallback, useEffect, useRef, useState } from "react";
import type { ItemSuggestion } from "@/hooks/useItemSuggestions";
import {
  EMPTY_PREFILL, autoFill, clearPrefill, coversTerm, pickSuggestion, typePrice, typeSize,
} from "@/lib/list/prefill";

export function useSuggestionPrefill({
  itemName, suggestions, resultTerm, enabled,
}: {
  itemName: string;
  suggestions: ItemSuggestion[];
  resultTerm: string;
  enabled: boolean;
}) {
  const [state, setState] = useState(EMPTY_PREFILL);
  const term = itemName.trim();
  const isStale = term.length >= 2 && resultTerm.trim() !== term;
  // The text in the field when the user tapped a suggestion
  const pickedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (term.length < 2) {
      setState((s) => (s.suggestion ? clearPrefill(s) : s));
      return;
    }
    // Results for an earlier term must never fill the current one
    if (isStale) return;
    // Only a suggestion covering everything typed may fill the fields
    const top = suggestions.find((item) => coversTerm(term, item.name));
    const picked = pickedForRef.current === term;
    setState((s) => {
      if (s.suggestion && (picked || coversTerm(term, s.suggestion.name))) return s;
      if (!top) return s.suggestion ? clearPrefill(s) : s;
      return autoFill(clearPrefill(s), top);
    });
  }, [suggestions, term, isStale, enabled]);

  return {
    selectedSuggestion: state.suggestion,
    manualSize: state.size,
    manualPrice: state.price,
    priceTyped: state.priceTyped,
    isStale,
    setManualSize: useCallback((v: string) => setState((s) => typeSize(s, v)), []),
    setManualPrice: useCallback((v: string) => setState((s) => typePrice(s, v)), []),
    selectSuggestion: useCallback((v: ItemSuggestion) => {
      pickedForRef.current = term;
      setState(pickSuggestion(v));
    }, [term]),
    clearSuggested: useCallback(() => setState(clearPrefill), []),
    resetPrefill: useCallback(() => setState(EMPTY_PREFILL), []),
  };
}
