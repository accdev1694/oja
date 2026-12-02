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
  const ctx = (userExists: boolean) => ({
    db: {
      query: () => ({ withIndex: () => ({ collect: async () => [] }) }),
      normalizeId: (_table: string, id: string) => (id === "garbage" ? null : id),
      get: async () => (userExists ? { _id: "user_1" } : null),
      patch: jest.fn(),
    },
  });
  const args = { stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active", currentPeriodStart: 1, currentPeriodEnd: 2 };

  it("throws for one of our users so Stripe retries", async () => {
    await expect(updated._handler(ctx(true), { ...args, userId: "user_1" })).rejects.toThrow("retry");
  });

  it("ignores customers that are not ours, and ended subscriptions", async () => {
    await expect(updated._handler(ctx(true), args)).resolves.toBeUndefined();
    await expect(updated._handler(ctx(true), { ...args, userId: "garbage" })).resolves.toBeUndefined();
    await expect(updated._handler(ctx(false), { ...args, userId: "user_1" })).resolves.toBeUndefined();
    await expect(updated._handler(ctx(true), { ...args, userId: "user_1", status: "cancelled" })).resolves.toBeUndefined();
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
