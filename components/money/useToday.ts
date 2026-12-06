import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { ukDay } from "@/convex/lib/money/period";

/** Today's UK date, refreshed when the app returns or midnight passes. */
export function useToday(): string {
  const [today, setToday] = useState(() => ukDay());
  useEffect(() => {
    const refresh = () => setToday(ukDay());
    const sub = AppState.addEventListener("change", (state) => state === "active" && refresh());
    const timer = setInterval(refresh, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);
  return today;
}
