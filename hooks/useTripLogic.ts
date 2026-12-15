import { useState, useCallback } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { haptic } from "@/lib/haptics/safeHaptics";
import type { Id } from "@/convex/_generated/dataModel";

export function useTripLogic({ listId }: { listId: Id<"shoppingLists"> }) {
  const finishTripMutation = useMutation(api.shoppingLists.finishTrip);
  const restockFromCheckedItemsMutation = useMutation(api.pantryItems.restockFromCheckedItems);
  const [isFinishing, setIsFinishing] = useState(false);

  /** Ends the shop: only ever called once the user has confirmed. */
  const finishTrip = useCallback(
    async (tillPence?: number) => {
      try {
        setIsFinishing(true);
        haptic("success");
        const result = await finishTripMutation({ id: listId, tillPence });
        await restockFromCheckedItemsMutation({ listId });
        return result;
      } finally {
        setIsFinishing(false);
      }
    },
    [listId, finishTripMutation, restockFromCheckedItemsMutation]
  );

  return { isFinishing, finishTrip };
}
