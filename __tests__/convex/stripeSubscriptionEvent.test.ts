import { getSubscriptionPeriod, isCancelScheduled, mapStripeStatus } from "../../convex/stripe/subscriptionEvent";

describe("getSubscriptionPeriod", () => {
  it("reads the period from the subscription item (current API versions)", () => {
    const sub = { items: { data: [{ current_period_start: 100, current_period_end: 200 }] } };
    expect(getSubscriptionPeriod(sub)).toEqual({ start: 100, end: 200 });
  });

  it("falls back to the subscription itself (older API versions)", () => {
    expect(getSubscriptionPeriod({ current_period_start: 1, current_period_end: 2 })).toEqual({ start: 1, end: 2 });
  });

  it("returns null when either bound is missing", () => {
    expect(getSubscriptionPeriod({})).toBeNull();
    expect(getSubscriptionPeriod({ items: { data: [] } })).toBeNull();
    expect(getSubscriptionPeriod({ items: { data: [{ current_period_start: 100 }] } })).toBeNull();
  });
});

describe("isCancelScheduled", () => {
  it("detects either way Stripe reports a scheduled cancellation", () => {
    expect(isCancelScheduled({ cancel_at_period_end: true })).toBe(true);
    expect(isCancelScheduled({ cancel_at_period_end: false, cancel_at: 200 })).toBe(true);
  });

  it("is false when nothing is scheduled", () => {
    expect(isCancelScheduled({})).toBe(false);
    expect(isCancelScheduled({ cancel_at_period_end: false, cancel_at: null })).toBe(false);
  });
});

describe("mapStripeStatus", () => {
  it.each([
    ["active", "active"],
    ["trialing", "trial"],
    ["past_due", "cancelled"],
    ["unpaid", "cancelled"],
    ["canceled", "cancelled"],
    ["paused", "expired"],
    ["incomplete_expired", "expired"],
  ])("maps %s to %s", (stripeStatus, expected) => {
    expect(mapStripeStatus(stripeStatus)).toBe(expected);
  });

  it("never grants access for incomplete or unknown statuses", () => {
    expect(mapStripeStatus("incomplete")).toBeNull();
    expect(mapStripeStatus("something_new")).toBeNull();
  });
});
