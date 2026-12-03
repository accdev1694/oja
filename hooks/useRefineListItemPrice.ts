import { useCallback } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { addedItemId } from "@/lib/list/addedItem";

/**
 * Pass an add mutation's result to improve a rough price in the background.
 * Never awaited and never throws: the server only touches rough, unticked items.
 * Pass an estimate already running for the item so it is reused, not repeated.
 */
export function useRefineListItemPrice() {
  const refine = useAction(api.ai.refineListItemPrice);

  return useCallback((result: unknown, after?: Promise<unknown>) => {
    const itemId = addedItemId(result);
    if (!itemId) return;
    const run = () => {
      try {
        void refine({ itemId })?.catch(() => {});
      } catch {
        // Refinement is optional
      }
    };
    if (after) void after.then(run, run);
    else run();
  }, [refine]);
}
