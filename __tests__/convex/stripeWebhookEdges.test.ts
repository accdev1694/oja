import { processWebhookEvent, handleCheckoutCompleted, handleSubscriptionUpdated } from "../../convex/stripe/webhooks";

const mockList = jest.fn();
const mockCreate = jest.fn();
jest.mock("stripe", () => ({
  __esModule: true,
  default: jest.fn(() => ({ invoiceItems: { list: mockList, create: mockCreate } })),
}));

type Handler = { _handler: (ctx: unknown, args: object) => Promise<unknown> };
const run = processWebhookEvent as unknown as Handler;
const updated = handleSubscriptionUpdated as unknown as Handler;
const checkout = handleCheckoutCompleted as unknown as Handler;

const invoiceEvent = (billing_reason: string) => ({
  eventId: "evt_1",
  eventType: "invoice.created",
  data: JSON.stringify({ id: "in_1", customer: "cus_1", status: "draft", billing_reason }),
});

const invoiceCtx = () => ({
  runMutation: jest
    .fn()
    .mockResolvedValueOnce({ alreadyExists: false })
    .mockResolvedValueOnce({ pointsApplied: 500, reservationId: "res_1" })
    .mockResolvedValue(undefined),
});

beforeEach(() => {
  mockList.mockReset().mockResolvedValue({ data: [] });
  mockCreate.mockReset();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("invoice.created", () => {
  it("does not touch points or Stripe for a first invoice", async () => {
    const ctx = invoiceCtx();
    await run._handler(ctx, invoiceEvent("subscription_create"));
    expect(ctx.runMutation).toHaveBeenCalledTimes(2); // mark processing, mark complete
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("releases the points and succeeds when the invoice is no longer editable", async () => {
    mockCreate.mockRejectedValue({ code: "invoice_not_editable" });
    const ctx = invoiceCtx();
    await expect(run._handler(ctx, invoiceEvent("subscription_cycle"))).resolves.toEqual({ success: true });
    expect(ctx.runMutation.mock.calls[2][1]).toEqual({ reservationId: "res_1" });
    expect(ctx.runMutation.mock.calls[3][1]).toEqual({ eventId: "evt_1" });
  });

  it("still fails the event for other Stripe errors", async () => {
    mockCreate.mockRejectedValue(new Error("Stripe is down"));
    const ctx = invoiceCtx();
    await expect(run._handler(ctx, invoiceEvent("subscription_cycle"))).rejects.toThrow("Stripe is down");
    expect(ctx.runMutation.mock.calls[3][1]).toHaveProperty("error");
  });
});

describe("subscription.updated with no row", () => {
  const makeCtx = (userExists: boolean, open: object[] = []) => {
    const insert = jest.fn();
    const ctx = {
      db: {
        query: (table: string) => ({
          withIndex: () => ({ collect: async () => (table === "discrepancies" ? open : []) }),
        }),
        normalizeId: (_table: string, id: string) => (id === "garbage" ? null : id),
        get: async () => (userExists ? { _id: "user_1" } : null),
        patch: jest.fn(),
        insert,
      },
    };
    return { ctx, insert };
  };
  const args = { stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active", currentPeriodStart: 1, currentPeriodEnd: 2, userId: "user_1" };
  const old = Date.now() - 2 * 60 * 60 * 1000;

  it("throws for a new subscription of ours so Stripe retries", async () => {
    const { ctx, insert } = makeCtx(true);
    await expect(updated._handler(ctx, { ...args, subscriptionCreated: Date.now() })).rejects.toThrow("retry");
    await expect(updated._handler(ctx, { ...args, eventCreated: Math.floor(Date.now() / 1000) })).rejects.toThrow("retry");
    expect(insert).not.toHaveBeenCalled();
  });

  it("records an old subscription for an admin and completes", async () => {
    const { ctx, insert } = makeCtx(true);
    // A fresh event on an old subscription: no checkout is coming
    await expect(
      updated._handler(ctx, { ...args, subscriptionCreated: old, eventCreated: Math.floor(Date.now() / 1000) })
    ).resolves.toBeUndefined();
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toBe("discrepancies");
  });

  it("does not record the same subscription twice", async () => {
    const { ctx, insert } = makeCtx(true, [
      { type: "stripe_subscription_without_row", metadata: { stripeSubscriptionId: "sub_1" } },
    ]);
    await updated._handler(ctx, { ...args, subscriptionCreated: old });
    expect(insert).not.toHaveBeenCalled();
  });

  it("ignores customers that are not ours, and ended subscriptions", async () => {
    const { ctx, insert } = makeCtx(true);
    const recent = { ...args, subscriptionCreated: Date.now() };
    await expect(updated._handler(ctx, { ...recent, userId: undefined })).resolves.toBeUndefined();
    await expect(updated._handler(ctx, { ...recent, userId: "garbage" })).resolves.toBeUndefined();
    await expect(updated._handler(makeCtx(false).ctx, recent)).resolves.toBeUndefined();
    await expect(updated._handler(ctx, { ...recent, status: "cancelled" })).resolves.toBeUndefined();
    expect(insert).not.toHaveBeenCalled();
  });
});

describe("checkout.session.completed for an unknown user", () => {
  it.each([["garbage", null], ["user_gone", "user_gone"]])("records %s once without throwing", async (userId, normalised) => {
    const insert = jest.fn();
    const ctx = { db: { insert, normalizeId: () => normalised, get: async () => null } };
    await expect(
      checkout._handler(ctx, { userId, planId: "premium_monthly", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" })
    ).resolves.toBeUndefined();
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toBe("discrepancies");
  });
});
