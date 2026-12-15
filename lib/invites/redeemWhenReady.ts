/**
 * Right after sign-up the account may not be ready on the server for a moment, so the
 * first try can fail for a reason that goes away. Tries again a few times, and gives up
 * at once on a refusal that will not change (a used code, a full space).
 */
export async function redeemWhenReady(
  redeem: (args: { code: string }) => Promise<unknown>,
  code: string,
  { tries = 6, waitMs = 1500 }: { tries?: number; waitMs?: number } = {}
): Promise<string | null> {
  let last: unknown;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      await redeem({ code });
      return null;
    } catch (error) {
      last = error;
      const data = error && typeof error === "object" && "data" in error ? (error as { data: unknown }).data : undefined;
      // A message the server chose to show is a real answer, not a timing problem
      if (typeof data === "string") return data;
      if (attempt < tries - 1) await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  console.warn("Invite code could not be used after sign-up:", last);
  return "We could not use that code yet. You can enter it again from Lists or Pockets.";
}
