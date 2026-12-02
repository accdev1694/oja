/** Readers for Stripe subscription objects as delivered by webhooks. */

interface PeriodFields {
  current_period_start?: number;
  current_period_end?: number;
}

export interface SubscriptionEventData extends PeriodFields {
  cancel_at_period_end?: boolean;
  cancel_at?: number | null;
  items?: { data?: PeriodFields[] };
}

/**
 * Billing period in Unix seconds. API versions from 2025-03-31 put it on each
 * subscription item; older ones put it on the subscription itself. Oja
 * subscriptions have a single item.
 */
export function getSubscriptionPeriod(
  sub: SubscriptionEventData
): { start: number; end: number } | null {
  const item = sub.items?.data?.[0];
  const start = item?.current_period_start ?? sub.current_period_start;
  const end = item?.current_period_end ?? sub.current_period_end;
  if (start === undefined || end === undefined) return null;
  return { start, end };
}

/**
 * True when a cancellation is scheduled. Subscriptions on flexible billing can
 * report this as a `cancel_at` timestamp instead of `cancel_at_period_end`.
 */
export function isCancelScheduled(sub: SubscriptionEventData): boolean {
  return sub.cancel_at_period_end === true || typeof sub.cancel_at === "number";
}
