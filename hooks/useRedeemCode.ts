/**
 * One way to use any invite code: a friend's Oja code, a shared list, or joint money.
 * Asks what the code is for and confirms it, then uses it.
 */
import { useCallback, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useGlassAlert } from "@/components/ui/glass";
import { safeHaptics } from "@/lib/haptics/safeHaptics";

export interface Redeemed {
  kind: "referral" | "list" | "space";
  listId?: Id<"shoppingLists">;
  spaceId?: Id<"moneySpaces">;
}

export const messageOf = (error: unknown) => {
  const data = error && typeof error === "object" && "data" in error ? (error as { data: unknown }).data : undefined;
  if (typeof data === "string") return data;
  const message = error instanceof Error ? error.message : "";
  // Convex wraps a thrown message in its own preamble, on a later line
  return message.match(/Uncaught (?:Convex)?Error: ([^\n]+)/)?.[1]?.trim() ?? "Something went wrong. Please try again.";
};

export function useRedeemCode() {
  const convex = useConvex();
  const redeem = useMutation(api.invites.redeem);
  const { alert } = useGlassAlert();
  const [busy, setBusy] = useState(false);

  const confirm = useCallback(
    (title: string, message: string) =>
      new Promise<boolean>((resolve) =>
        alert(title, message, [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          { text: "Join", onPress: () => resolve(true) },
        ])
      ),
    [alert]
  );

  /** Resolves with what was joined, or null when the code was refused or the person said no. */
  const redeemCode = useCallback(
    async (code: string): Promise<Redeemed | null> => {
      if (!code.trim()) {
        alert("Enter a code", "Type the code you were given.");
        return null;
      }
      setBusy(true);
      safeHaptics.medium();
      try {
        const what = await convex.query(api.invites.preview, { code });
        const ask =
          what.kind === "list" ? `Join ${what.from}'s list "${what.title}"?`
          : what.kind === "space" ? `Join ${what.from}'s joint money "${what.title}"?`
          : `Use ${what.from}'s Oja code?`;
        if (!(await confirm("Join with this code?", ask))) return null;
        const done = await redeem({ code });
        safeHaptics.success();
        return done;
      } catch (error) {
        safeHaptics.error();
        alert("Could not use that code", messageOf(error));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [convex, redeem, alert, confirm]
  );

  return { redeemCode, busy };
}
