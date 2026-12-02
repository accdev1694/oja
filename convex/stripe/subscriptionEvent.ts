/** Readers for Stripe subscription objects as delivered by webhooks. */

interface PeriodFields {
  current_period_start?: number;
  current_period_end?: number;
}

export interface SubscriptionEventData extends PeriodFields {
  cancel_at_period_end?: boolean;
  cancel_at?: number | null;
  items?: { data?: (PeriodFields & { price?: { id?: string } })[] };
  metadata?: Record<string, string>;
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
 * When paid access is scheduled to end, in Unix seconds, or null if nothing is
 * scheduled for the current period. Flexible billing can report a cancellation
 * as a `cancel_at` timestamp instead of `cancel_at_period_end`. A `cancel_at`
 * in a later period is ignored until that period starts.
 */
export function getScheduledEnd(sub: SubscriptionEventData, periodEnd: number): number | null {
  if (typeof sub.cancel_at === "number" && sub.cancel_at <= periodEnd) return sub.cancel_at;
  return sub.cancel_at_period_end === true ? periodEnd : null;
}

export type PaidPlan = "premium_monthly" | "premium_annual";

/**
 * The plan the customer is paying for now. The price wins because a plan switch
 * in the billing portal leaves the checkout metadata unchanged.
 */
export function getPlan(
  sub: SubscriptionEventData,
  priceIds: { monthly?: string; annual?: string }
): PaidPlan | undefined {
  const priceId = sub.items?.data?.[0]?.price?.id;
  if (priceId && priceId === priceIds.monthly) return "premium_monthly";
  if (priceId && priceId === priceIds.annual) return "premium_annual";
  const planId = sub.metadata?.planId;
  return planId === "premium_monthly" || planId === "premium_annual" ? planId : undefined;
}

/**
 * Picks the row an event belongs to: the one with the same subscription id,
 * otherwise the newest row for the customer.
 */
export function pickSubscriptionRow<T extends { stripeSubscriptionId?: string; createdAt: number }>(
  rows: T[],
  stripeSubscriptionId?: string
): T | null {
  const match = stripeSubscriptionId
    ? rows.find((row) => row.stripeSubscriptionId === stripeSubscriptionId)
    : undefined;
  return match ?? [...rows].sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

/**
 * True when an event must not change the row: it is older than one already
 * applied to the same subscription, or it ends or downgrades a subscription the
 * row has since replaced.
 */
export function isStaleEvent(
  row: { stripeSubscriptionId?: string; lastStripeEventAt?: number },
  event: { stripeSubscriptionId?: string; eventCreated?: number; grantsAccess: boolean }
): boolean {
  const { stripeSubscriptionId: id, eventCreated, grantsAccess } = event;
  if (id && row.stripeSubscriptionId && id !== row.stripeSubscriptionId) return !grantsAccess;
  if (eventCreated === undefined || row.lastStripeEventAt === undefined) return false;
  return id === row.stripeSubscriptionId && eventCreated < row.lastStripeEventAt;
}

/**
 * Maps a Stripe status to Oja's. Returns null when the update must not change
 * access: `incomplete` (first payment pending), `past_due` (Stripe is still
 * retrying; it later sends `unpaid` or deletes) and statuses we do not know.
 * A scheduled cancellation does not change the status: the user keeps Premium
 * until Stripe sends customer.subscription.deleted.
 */
export function mapStripeStatus(
  stripeStatus: string
): "active" | "cancelled" | "expired" | "trial" | null {
  switch (stripeStatus) {
    case "active": return "active";
    case "trialing": return "trial";
    case "canceled":
    case "unpaid": return "cancelled";
    case "paused":
    case "incomplete_expired": return "expired";
    default: return null;
  }
}
