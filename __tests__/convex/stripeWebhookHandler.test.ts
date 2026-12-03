import { processWebhookEvent } from "../../convex/stripe/webhooks";
import { markWebhookProcessing } from "../../convex/stripe/webhookLog";
import { handleCheckoutCompleted } from "../../convex/stripe/webhooks";
import { reservePoints } from "../../convex/stripe/credits";

type Handler<A> = { _handler: (ctx: unknown, args: A) => Promise<unknown> };
type EventArgs = { eventId: string; eventType: string; data: string; eventCreated?: number };

const run = processWebhookEvent as unknown as Handler<EventArgs>;
const mark = markWebhookProcessing as unknown as Handler<{ eventId: string; eventType: string }>;

const updated = (data: object): EventArgs => ({
  eventId: "evt_1",
  eventType: "customer.subscription.updated",
  data: JSON.stringify(data),
  eventCreated: 123,
});

describe("processWebhookEvent: customer.subscription.updated", () => {
  it("applies a current-API payload that has the period only on the item", async () => {
    const runMutation = jest.fn().mockResolvedValue({ alreadyExists: false });
    await run._handler(
      { runMutation },
      updated({
        id: "sub_1",
        customer: "cus_1",
        status: "active",
        cancel_at_period_end: true,
        items: { data: [{ current_period_start: 10, current_period_end: 20 }] },
      })
    );
    expect(runMutation.mock.calls[1][1]).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodStart: 10000,
      currentPeriodEnd: 20000,
      eventCreated: 123,
    });
  });

  it("marks an unreadable payload failed and throws so Stripe retries", async () => {
    const runMutation = jest.fn().mockResolvedValue({ alreadyExists: false });
    jest.spyOn(console, "error").mockImplementation(() => {});
    await expect(run._handler({ runMutation }, updated({ id: "sub_1" }))).rejects.toThrow("missing required fields");
    expect(runMutation.mock.calls[1][1]).toMatchObject({ eventId: "evt_1" });
    expect(runMutation.mock.calls[1][1]).toHaveProperty("error");
  });
});

describe("markWebhookProcessing", () => {
  const ctxWith = (status: string, processedAt = Date.now()) => {
    const patch = jest.fn();
    const first = jest.fn().mockResolvedValue({ _id: "row_1", status, processedAt });
    return { patch, ctx: { db: { patch, query: () => ({ withIndex: () => ({ first }) }) } } };
  };

  it("runs a failed event again", async () => {
    const { ctx, patch } = ctxWith("failed");
    await expect(mark._handler(ctx, { eventId: "evt_1", eventType: "x" })).resolves.toMatchObject({ alreadyExists: false });
    expect(patch).toHaveBeenCalled();
  });

  it("runs an abandoned event again, but not one still running", async () => {
    const old = ctxWith("processing", Date.now() - 60 * 60 * 1000);
    await expect(mark._handler(old.ctx, { eventId: "evt_1", eventType: "x" })).resolves.toMatchObject({ alreadyExists: false });
    const fresh = ctxWith("processing");
    await expect(mark._handler(fresh.ctx, { eventId: "evt_1", eventType: "x" })).resolves.toMatchObject({ alreadyExists: true });
  });

  it("skips a completed event", async () => {
    const { ctx, patch } = ctxWith("completed");
    await expect(mark._handler(ctx, { eventId: "evt_1", eventType: "x" })).resolves.toMatchObject({ alreadyExists: true });
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("late and retried events", () => {
  it("ignores a late checkout after the subscription ended", async () => {
    const row = { _id: "row_1", status: "expired", stripeSubscriptionId: "sub_1", lastStripeEventAt: 500 };
    const patch = jest.fn();
    const insert = jest.fn();
    const ctx = {
      db: { patch, insert, normalizeId: (_t: string, id: string) => id, get: async () => ({ _id: "user_1" }), query: () => ({ withIndex: () => ({ order: () => ({ first: async () => row }) }) }) },
    };
    const checkout = handleCheckoutCompleted as unknown as Handler<object>;
    await checkout._handler(ctx, { userId: "user_1", planId: "premium_monthly", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", eventCreated: 100 });
    expect(patch).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("reserves the same points amount again for a retried invoice", async () => {
    const results: Record<string, object[]> = {
      subscriptions: [{ userId: "user_1", createdAt: 1, plan: "premium_monthly" }],
      pointsReservations: [{ _id: "res_1", status: "released", amount: 500 }],
    };
    const ctx = {
      db: {
        patch: jest.fn(),
        query: (table: string) => ({ withIndex: () => ({ collect: async () => results[table], first: async () => ({ availablePoints: 1500 }) }) }),
      },
    };
    const reserve = reservePoints as unknown as Handler<object>;
    await expect(reserve._handler(ctx, { stripeCustomerId: "cus_1", stripeInvoiceId: "in_1" })).resolves.toMatchObject({ pointsApplied: 500, reservationId: "res_1" });
  });
});
