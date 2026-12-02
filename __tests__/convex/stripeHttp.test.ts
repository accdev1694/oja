const mockConstructEvent = jest.fn();

// Only the async verifier exists: the sync one throws on Convex's runtime.
jest.mock("stripe", () => ({
  __esModule: true,
  default: jest.fn(() => ({ webhooks: { constructEventAsync: mockConstructEvent } })),
}));

type Handler = { _handler: (ctx: unknown, request: unknown) => Promise<{ status: number }> };

async function post(runAction: jest.Mock) {
  const { default: http } = await import("../../convex/http");
  const route = http.getRoutes().find(([path]) => path === "/stripe-webhook");
  const handler = route![2] as unknown as Handler;
  const request = { text: async () => "{}", headers: { get: () => "t=1,v1=abc" } };
  return handler._handler({ runAction }, request);
}

describe("POST /stripe-webhook", () => {
  it("verifies the signature asynchronously and processes the event", async () => {
    mockConstructEvent.mockResolvedValue({ id: "evt_1", type: "checkout.session.completed", created: 5, data: { object: {} } });
    const runAction = jest.fn();
    const response = await post(runAction);
    expect(response.status).toBe(200);
    expect(runAction.mock.calls[0][1]).toMatchObject({ eventId: "evt_1", eventCreated: 5 });
  });

  it("rejects a bad signature without processing", async () => {
    mockConstructEvent.mockRejectedValue(new Error("No signatures found"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    const runAction = jest.fn();
    const response = await post(runAction);
    expect(response.status).toBe(400);
    expect(runAction).not.toHaveBeenCalled();
  });
});
