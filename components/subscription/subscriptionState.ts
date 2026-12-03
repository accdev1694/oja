/** Decides what the subscription screen may claim about a user's plan. */

export interface SubscriptionLike {
  plan?: string;
  status?: string;
  isActive?: boolean;
  isAdminOverride?: boolean;
  stripeSubscriptionId?: string;
  cancelAtPeriodEnd?: boolean;
  trialEndsAt?: number;
  currentPeriodEnd?: number;
}

/** "complimentary" is premium access that Stripe does not bill. */
export type SubscriptionKind = "admin" | "freeTrial" | "paying" | "complimentary" | "free";

export interface SubscriptionView {
  kind: SubscriptionKind;
  isCancelScheduled: boolean;
  isExpired: boolean;
}

export function getSubscriptionView(sub: SubscriptionLike | null | undefined): SubscriptionView {
  if (sub?.isAdminOverride) return { kind: "admin", isCancelScheduled: false, isExpired: false };
  const isExpired = sub?.status === "expired";
  // A user with no subscription row has status "active" but no isActive.
  if (!sub?.isActive) return { kind: "free", isCancelScheduled: false, isExpired };
  const kind: SubscriptionKind = sub.stripeSubscriptionId
    ? "paying"
    : sub.status === "trial" ? "freeTrial" : "complimentary";
  return { kind, isCancelScheduled: kind === "paying" && sub.cancelAtPeriodEnd === true, isExpired };
}

export interface CancelText {
  title: string;
  body: string;
  keep: string;
  confirm: string;
  doneTitle: string;
  doneBody: string;
}

/** The cancel dialog. Ending a free trial removes Premium at once; a paid plan runs on. */
export function getCancelText(kind: SubscriptionKind): CancelText {
  if (kind === "freeTrial") {
    return {
      title: "End Free Trial?",
      body: "Premium stops straight away and you go to the free plan: 2 lists and 30 pantry items. Pantry items over the limit are archived. The trial cannot be restarted. You have not been charged.",
      keep: "Keep Trial",
      confirm: "End trial",
      doneTitle: "Trial Ended",
      doneBody: "You are now on the free plan. You have not been charged.",
    };
  }
  return {
    title: "Cancel Subscription?",
    body: "You keep Premium until the end of your billing period, then go back to 2 lists and 30 pantry items. Your scan rewards tier will be kept.",
    keep: "Keep Subscription",
    confirm: "Cancel plan",
    doneTitle: "Subscription Cancelled",
    doneBody: "You won't be billed again. Paid access continues until the end of your billing period.",
  };
}

export interface PlanCardText {
  title: string;
  status: string;
  dateLine: string | null;
}

export function getPlanCardText(
  sub: SubscriptionLike | null | undefined,
  formatDate: (ms: number) => string = (ms) => new Date(ms).toLocaleDateString()
): PlanCardText {
  const { kind, isCancelScheduled } = getSubscriptionView(sub);
  const dated = (label: string, ms: number | undefined) => (ms ? `${label} ${formatDate(ms)}` : null);
  const planName = sub?.plan === "premium_annual" ? "Premium Annual" : "Premium Monthly";

  switch (kind) {
    case "admin":
      return { title: "Admin Access", status: "Full platform access enabled", dateLine: null };
    case "freeTrial":
      return {
        title: "Free Trial",
        status: "Full Premium access. Nothing has been bought.",
        dateLine: dated("Trial ends", sub?.trialEndsAt ?? sub?.currentPeriodEnd),
      };
    case "paying":
      if (isCancelScheduled) {
        return { title: planName, status: "Cancelled", dateLine: dated("Access ends", sub?.currentPeriodEnd) };
      }
      return sub?.status === "trial"
        ? { title: planName, status: "Trial Active", dateLine: dated("Renews", sub?.currentPeriodEnd) }
        : { title: planName, status: "Active", dateLine: dated("Renews", sub?.currentPeriodEnd) };
    case "complimentary":
      return { title: "Premium", status: "Active", dateLine: dated("Access until", sub?.currentPeriodEnd) };
    default:
      return { title: "Free Plan", status: "Upgrade for unlimited lists & pantry", dateLine: null };
  }
}
