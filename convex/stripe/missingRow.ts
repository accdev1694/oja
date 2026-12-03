/** A subscription.updated for one of our users that has no subscription row. */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** checkout.session.completed follows within minutes when it is coming at all */
export const CHECKOUT_WAIT_MS = 60 * 60 * 1000;

const TYPE = "stripe_subscription_without_row";

export async function handleMissingRow(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
    subscriptionCreated?: number;
    /** Unix seconds, as Stripe sends event.created */
    eventCreated?: number;
  }
): Promise<void> {
  const startedAt =
    args.subscriptionCreated ??
    (args.eventCreated === undefined ? undefined : args.eventCreated * 1000);

  // A new subscription may simply be ahead of its checkout: let Stripe retry.
  if (startedAt !== undefined && Date.now() - startedAt < CHECKOUT_WAIT_MS) {
    throw new Error(`No subscription row yet for ${args.stripeSubscriptionId}; retry after checkout`);
  }

  // No checkout is coming. Record it once for an admin and complete the event.
  const open = await ctx.db
    .query("discrepancies")
    .withIndex("by_status", (q) => q.eq("status", "open"))
    .collect();
  if (open.some((d) => d.type === TYPE && d.metadata.stripeSubscriptionId === args.stripeSubscriptionId)) {
    return;
  }
  console.error(`[Webhook] No subscription row for ${args.stripeSubscriptionId}`);
  await ctx.db.insert("discrepancies", {
    type: TYPE,
    severity: "high",
    description: `Stripe reports an active subscription with no record here. Check ${args.stripeSubscriptionId} in Stripe.`,
    metadata: {
      userId: args.userId,
      stripeCustomerId: args.stripeCustomerId,
      stripeSubscriptionId: args.stripeSubscriptionId,
    },
    status: "open",
    createdAt: Date.now(),
  });
}
