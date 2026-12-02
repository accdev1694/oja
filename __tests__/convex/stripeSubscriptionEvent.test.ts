import {
  getPlan,
  getScheduledEnd,
  getSubscriptionPeriod,
  isStaleEvent,
  mapStripeStatus,
  pickSubscriptionRow,
} from "../../convex/stripe/subscriptionEvent";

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
    expect(getSubscriptionPeriod({ items: { data: [{ current_period_start: 100 }] } })).toBeNull();
  });
});

describe("getScheduledEnd", () => {
  it("uses the period end or an earlier cancel_at", () => {
    expect(getScheduledEnd({ cancel_at_period_end: true }, 200)).toBe(200);
    expect(getScheduledEnd({ cancel_at: 150 }, 200)).toBe(150);
  });

  it("is null when nothing is scheduled in this period", () => {
    expect(getScheduledEnd({ cancel_at: null }, 200)).toBeNull();
    expect(getScheduledEnd({ cancel_at: 900 }, 200)).toBeNull();
  });
});

describe("getPlan", () => {
  const prices = { monthly: "price_m", annual: "price_a" };

  it("follows the price, not stale checkout metadata", () => {
    const sub = { items: { data: [{ price: { id: "price_a" } }] }, metadata: { planId: "premium_monthly" } };
    expect(getPlan(sub, prices)).toBe("premium_annual");
  });

  it("falls back to valid metadata only", () => {
    expect(getPlan({ metadata: { planId: "premium_monthly" } }, prices)).toBe("premium_monthly");
    expect(getPlan({ metadata: { planId: "gold" } }, prices)).toBeUndefined();
  });
});

describe("pickSubscriptionRow", () => {
  const rows = [
    { stripeSubscriptionId: "sub_old", createdAt: 1 },
    { stripeSubscriptionId: "sub_new", createdAt: 2 },
  ];

  it("prefers the matching subscription, then the newest row", () => {
    expect(pickSubscriptionRow(rows, "sub_old")).toBe(rows[0]);
    expect(pickSubscriptionRow(rows, "sub_other")).toBe(rows[1]);
    expect(pickSubscriptionRow(rows)).toBe(rows[1]);
    expect(pickSubscriptionRow([])).toBeNull();
  });
});

describe("isStaleEvent", () => {
  const row = { stripeSubscriptionId: "sub_new", lastStripeEventAt: 100 };

  it("drops an older event for the same subscription", () => {
    expect(isStaleEvent(row, { stripeSubscriptionId: "sub_new", eventCreated: 99, grantsAccess: true })).toBe(true);
    expect(isStaleEvent(row, { stripeSubscriptionId: "sub_new", eventCreated: 100, grantsAccess: false })).toBe(false);
  });

  it("does not let a replaced subscription remove access", () => {
    expect(isStaleEvent(row, { stripeSubscriptionId: "sub_old", eventCreated: 500, grantsAccess: false })).toBe(true);
  });

  it("accepts a newer subscription, but not a late event from an old one", () => {
    expect(isStaleEvent(row, { stripeSubscriptionId: "sub_next", eventCreated: 150, grantsAccess: true })).toBe(false);
    expect(isStaleEvent(row, { stripeSubscriptionId: "sub_old", eventCreated: 50, grantsAccess: true })).toBe(true);
  });
});

describe("mapStripeStatus", () => {
  it.each([
    ["active", "active"],
    ["trialing", "trial"],
    ["unpaid", "cancelled"],
    ["canceled", "cancelled"],
    ["paused", "expired"],
    ["incomplete_expired", "expired"],
  ])("maps %s to %s", (stripeStatus, expected) => {
    expect(mapStripeStatus(stripeStatus)).toBe(expected);
  });

  it("leaves access alone while payment is pending or being retried", () => {
    expect(mapStripeStatus("past_due")).toBeNull();
    expect(mapStripeStatus("incomplete")).toBeNull();
    expect(mapStripeStatus("something_new")).toBeNull();
  });
});
