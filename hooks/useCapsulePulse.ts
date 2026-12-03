import { useEffect } from "react";
import {
  cancelAnimation, Easing, useAnimatedStyle, useSharedValue,
  withRepeat, withSequence, withTiming,
} from "react-native-reanimated";

/** Gentle repeating pulse for the pantry "add all" button. */
export function useCapsulePulse(active: boolean) {
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (active) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.2, { duration: 1000, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.ease) }),
        ), -1, false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = 1;
    }
    return () => cancelAnimation(pulse);
  }, [active, pulse]);

  return useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
}
