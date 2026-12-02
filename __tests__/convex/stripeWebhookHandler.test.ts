import { processWebhookEvent } from "../../convex/stripe/webhooks";
import { markWebhookProcessing } from "../../convex/stripe/webhookLog";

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
  const ctxWith = (status: string) => {
    const patch = jest.fn();
    const first = jest.fn().mockResolvedValue({ _id: "row_1", status });
    return { patch, ctx: { db: { patch, query: () => ({ withIndex: () => ({ first }) }) } } };
  };

  it("runs a failed event again", async () => {
    const { ctx, patch } = ctxWith("failed");
    await expect(mark._handler(ctx, { eventId: "evt_1", eventType: "x" })).resolves.toMatchObject({ alreadyExists: false });
    expect(patch).toHaveBeenCalled();
  });

  it("skips a completed event", async () => {
    const { ctx, patch } = ctxWith("completed");
    await expect(mark._handler(ctx, { eventId: "evt_1", eventType: "x" })).resolves.toMatchObject({ alreadyExists: true });
    expect(patch).not.toHaveBeenCalled();
  });
});
