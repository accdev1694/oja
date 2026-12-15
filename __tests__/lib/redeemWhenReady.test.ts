import { redeemWhenReady } from "../../lib/invites/redeemWhenReady";

const fast = { tries: 3, waitMs: 0 };

describe("redeemWhenReady", () => {
  it("tries again while the account is not ready, then succeeds", async () => {
    const redeem = jest.fn().mockRejectedValueOnce(new Error("Not authenticated")).mockResolvedValue({ kind: "list" });
    expect(await redeemWhenReady(redeem, "ABC123", fast)).toBeNull();
    expect(redeem).toHaveBeenCalledTimes(2);
  });

  it("stops at once on a refusal the server chose to show", async () => {
    const redeem = jest.fn().mockRejectedValue({ data: "Invalid or expired invite code" });
    expect(await redeemWhenReady(redeem, "ABC123", fast)).toBe("Invalid or expired invite code");
    expect(redeem).toHaveBeenCalledTimes(1);
  });

  it("gives up with a plain message after the last try", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const redeem = jest.fn().mockRejectedValue(new Error("Server Error"));
    expect(await redeemWhenReady(redeem, "ABC123", fast)).toMatch(/enter it again/);
    expect(redeem).toHaveBeenCalledTimes(3);
  });
});
