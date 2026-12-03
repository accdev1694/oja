/** Applies a customer's points to an upcoming Stripe invoice as a credit line. */
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";

export interface CreditableInvoice {
  id: string;
  customer: string;
  billing_reason?: string;
  status?: string;
}

/** True for the Stripe error raised when an invoice can no longer take new lines. */
export function isInvoiceNotEditableError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === "invoice_not_editable") return true;
  return typeof message === "string" && /no longer editable|not editable|finali[sz]ed invoice/i.test(message);
}

export async function applyPointsToInvoice(ctx: ActionCtx, invoice: CreditableInvoice): Promise<void> {
  // A subscription's first invoice (subscription_create) is finalised at once,
  // so only renewals can take a credit. The points stay for the next renewal.
  if (invoice.billing_reason !== "subscription_cycle" || invoice.status !== "draft") return;

  const creditResult = await ctx.runMutation(internal.stripe.reservePoints, {
    stripeCustomerId: invoice.customer,
    stripeInvoiceId: invoice.id,
  });
  if (!creditResult || creditResult.pointsApplied <= 0) return;

  const Stripe = (await import("stripe")).default;
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
    apiVersion: "2026-01-28.clover" as const,
  });
  const creditAmountPence = Math.round(creditResult.pointsApplied / 10);

  try {
    // An earlier attempt may have added the credit and then failed.
    const items = await stripe.invoiceItems.list({ invoice: invoice.id, limit: 100 });
    const added = items.data.find((item) => item.description?.startsWith("Oja Points redemption"));
    const invoiceItem = added ?? await stripe.invoiceItems.create({
      customer: invoice.customer,
      invoice: invoice.id,
      amount: -creditAmountPence,
      currency: "gbp",
      description: `Oja Points redemption (${creditResult.pointsApplied} pts applied)`,
    }, { idempotencyKey: `oja_points_${invoice.id}` }); // a retried event must not credit twice
    await ctx.runMutation(internal.stripe.confirmPointsRedemption, {
      reservationId: creditResult.reservationId,
      stripeInvoiceItemId: invoiceItem.id,
    });
  } catch (stripeError: unknown) {
    await ctx.runMutation(internal.stripe.releasePoints, { reservationId: creditResult.reservationId });
    // The payload says "draft" as of creation; a late delivery can find it finalised.
    // Retrying cannot help, so the event succeeds and the points are kept.
    if (isInvoiceNotEditableError(stripeError)) {
      console.warn(`[Webhook] Invoice ${invoice.id} is no longer editable; points kept for the next one`);
      return;
    }
    console.error(`[Webhook] Stripe invoice item creation failed for ${invoice.id}:`, stripeError);
    throw stripeError;
  }
}
