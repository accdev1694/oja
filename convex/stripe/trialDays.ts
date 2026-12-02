/** The one place trial days are counted, so every screen shows the same number. */

const MS_PER_DAY = 24 * 60 * 60 * 1000;
// Stops a device clock slightly behind the server turning a new 7-day trial into "8 days".
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** Whole days left, rounded up: 0 once ended, at least 1 while still running. */
export function getTrialDaysLeft(trialEndsAt: number | undefined, now: number = Date.now()): number {
  if (!trialEndsAt || trialEndsAt <= now) return 0;
  return Math.max(1, Math.ceil((trialEndsAt - now - CLOCK_SKEW_MS) / MS_PER_DAY));
}
