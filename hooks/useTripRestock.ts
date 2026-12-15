import { useCallback, useState } from "react";
import { useRouter } from "expo-router";
import { useMutation } from "convex/react";
import * as Haptics from "expo-haptics";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { colors, useGlassAlert } from "@/components/ui/glass";

/** Restocks the pantry from a finished trip, asking first when the trip was a while ago. */
export function useTripRestock({
  listId,
  completedAt,
  showToast,
}: {
  listId: Id<"shoppingLists">;
  completedAt?: number;
  showToast: (message: string, icon: string, iconColor: string) => void;
}) {
  const router = useRouter();
  const { alert } = useGlassAlert();
  const bulkRestock = useMutation(api.pantryItems.bulkRestockFromTrip);
  const [restockState, setRestockState] = useState<"idle" | "loading" | "done">("idle");

  const doAutoRestock = useCallback(async () => {
    setRestockState("loading");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const result = await bulkRestock({ listId });
      setRestockState("done");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(
        result.restockedCount > 0
          ? `${result.restockedCount} item${result.restockedCount === 1 ? "" : "s"} restocked`
          : "All items already stocked",
        "fridge",
        colors.accent.primary,
      );
    } catch {
      setRestockState("idle");
    }
  }, [bulkRestock, listId, showToast]);

  const handleAutoRestock = useCallback(() => {
    if (restockState !== "idle") return;

    const daysSince = completedAt
      ? (Date.now() - completedAt) / (1000 * 60 * 60 * 24)
      : 0;

    if (daysSince > 1) {
      alert(
        "Still fully stocked?",
        "It\u2019s been a while since this trip. Have you used any of these items?",
        [
          {
            text: "No, update manually",
            style: "cancel",
            onPress: () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.navigate("/(app)/(tabs)/" as never);
            },
          },
          {
            text: "Yes, restock all",
            style: "default",
            onPress: () => doAutoRestock(),
          },
        ],
      );
    } else {
      doAutoRestock();
    }
  }, [restockState, completedAt, alert, doAutoRestock, router]);

  return { restockState, handleAutoRestock };
}
