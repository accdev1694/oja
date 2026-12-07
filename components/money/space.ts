import { useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Id } from "@/convex/_generated/dataModel";

/** Which pockets are on screen: a joint space, or undefined for the person's own. */
type SpaceId = Id<"moneySpaces"> | undefined;

const KEY = "oja.money.space";
const listeners = new Set<() => void>();
let current: SpaceId;
let loaded = false;

const notify = () => listeners.forEach((listener) => listener());

export function setMoneySpace(id: SpaceId) {
  current = id;
  notify();
  (id ? AsyncStorage.setItem(KEY, id) : AsyncStorage.removeItem(KEY)).catch(() => undefined);
}

export function useMoneySpace(): SpaceId {
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    AsyncStorage.getItem(KEY)
      .then((saved) => {
        if (saved && current === undefined) {
          current = saved as Id<"moneySpaces">;
          notify();
        }
      })
      .catch(() => undefined);
  }, []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => undefined
  );
}
