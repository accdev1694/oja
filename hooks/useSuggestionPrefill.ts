import { useCallback, useEffect, useState } from "react";
import type { ItemSuggestion } from "@/hooks/useItemSuggestions";
import {
  EMPTY_PREFILL, autoFill, clearPrefill, pickSuggestion, typePrice, typeSize,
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

  useEffect(() => {
    if (!enabled) return;
    if (term.length < 2) {
      setState((s) => (s.suggestion ? clearPrefill(s) : s));
      return;
    }
    // Results for an earlier term must never fill the current one
    if (isStale) return;
    const top = suggestions[0];
    setState((s) => {
      if (!top) return s.suggestion ? clearPrefill(s) : s;
      return s.suggestion ? s : autoFill(s, top);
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
    selectSuggestion: useCallback((v: ItemSuggestion) => setState(pickSuggestion(v)), []),
    clearSuggested: useCallback(() => setState(clearPrefill), []),
    resetPrefill: useCallback(() => setState(EMPTY_PREFILL), []),
  };
}
