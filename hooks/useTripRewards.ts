import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

type Summary = FunctionReturnType<typeof api.shoppingLists.getTripSummary>;

/** Personal records, savings milestones, the streak and challenge progress for a finished trip. */
export function useTripRewards({
  summary,
  onNewRecord,
  onSavingsMilestone,
}: {
  summary: Summary | undefined;
  onNewRecord: (kind: "biggestSaving" | "cheapestTrip" | "mostItemsInTrip", value: string) => void;
  onSavingsMilestone: (totalSaved: number) => void;
}) {
  const personalBests = useQuery(api.insights.getPersonalBests);
  const savingsJar = useQuery(api.insights.getSavingsJar);
  const activeChallenge = useQuery(api.insights.getActiveChallenge);
  const updateStreak = useMutation(api.insights.updateStreak);
  const updateChallengeProgress = useMutation(api.insights.updateChallengeProgress);
  const recordChecked = useRef(false);
  const milestoneChecked = useRef(false);

  // Check for new personal records once both data are loaded
  useEffect(() => {
    if (!summary || !personalBests || recordChecked.current) return;
    recordChecked.current = true;

    const saving = summary.savedMoney ? Math.abs(summary.difference) : 0;
    if (saving > 0 && saving >= personalBests.biggestSaving) {
      onNewRecord("biggestSaving", `£${saving.toFixed(2)}`);
    } else if (summary.actualTotal > 0 && summary.actualTotal <= personalBests.cheapestTrip && personalBests.cheapestTrip < 999999) {
      onNewRecord("cheapestTrip", `£${summary.actualTotal.toFixed(2)}`);
    } else if (summary.checkedCount > personalBests.mostItemsInTrip) {
      onNewRecord("mostItemsInTrip", `${summary.checkedCount} items`);
    }
  }, [summary, personalBests, onNewRecord]);

  // Check for savings milestones (delayed so it doesn't clash with personal bests)
  useEffect(() => {
    if (!savingsJar || milestoneChecked.current || !summary) return;

    // Only show milestone if no personal best toast is showing
    if (recordChecked.current && savingsJar.totalSaved > 0) {
      const timer = setTimeout(() => {
        milestoneChecked.current = true;
        onSavingsMilestone(savingsJar.totalSaved);
      }, 3000); // Show 3s after load to not compete with personal best toast
      return () => clearTimeout(timer);
    }
    milestoneChecked.current = true;
  }, [savingsJar, summary, onSavingsMilestone]);

  // Gamification: update streak and challenge progress on trip completion
  const gamificationDone = useRef(false);
  useEffect(() => {
    if (!summary || gamificationDone.current) return;
    gamificationDone.current = true;

    (async () => {
      try {
        // Update shopping streak
        await updateStreak({ type: "shopping" });

        // Update challenge progress based on trip outcome
        if (activeChallenge && !activeChallenge.completedAt) {
          if (activeChallenge.type === "complete_lists") {
            await updateChallengeProgress({ challengeId: activeChallenge._id, increment: 1 });
          } else if (activeChallenge.type === "under_budget" && summary.savedMoney) {
            await updateChallengeProgress({ challengeId: activeChallenge._id, increment: 1 });
          } else if (activeChallenge.type === "save_money" && summary.savedMoney) {
            await updateChallengeProgress({ challengeId: activeChallenge._id, increment: Math.abs(summary.difference) });
          }
        }
      } catch (err) {
        console.warn("Gamification update failed:", err);
      }
    })();
  }, [summary, activeChallenge, updateStreak, updateChallengeProgress]);
}
