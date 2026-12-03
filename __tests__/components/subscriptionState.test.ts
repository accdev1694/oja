import { getCancelText, getPlanCardText, getSubscriptionView } from "../../components/subscription/subscriptionState";
import { getTrialDaysLeft } from "../../convex/stripe/trialDays";

const DAY = 24 * 60 * 60 * 1000;
const date = (ms: number) => `D${ms}`;

describe("getSubscriptionView / getPlanCardText", () => {
  it("shows an app trial as a free trial with no renewal wording", () => {
    const sub = { plan: "premium_monthly", status: "trial", isActive: true, trialEndsAt: 7, currentPeriodEnd: 7 };
    expect(getSubscriptionView(sub).kind).toBe("freeTrial");
    const text = getPlanCardText(sub, date);
    expect(text).toMatchObject({ title: "Free Trial", dateLine: "Trial ends D7" });
    expect(JSON.stringify(text)).not.toMatch(/Renews|Monthly/);
  });

  it("renews only for paying subscribers; cancelled ones see when access ends", () => {
    const sub = { plan: "premium_annual", status: "active", isActive: true, stripeSubscriptionId: "sub_1", currentPeriodEnd: 9 };
    expect(getSubscriptionView(sub).kind).toBe("paying");
    expect(getPlanCardText(sub, date).dateLine).toBe("Renews D9");
    expect(getPlanCardText({ ...sub, cancelAtPeriodEnd: true }, date).dateLine).toBe("Access ends D9");
  });

  it("does not treat a user with no row, or an expired one, as premium", () => {
    expect(getSubscriptionView({ plan: "free", status: "active" }).kind).toBe("free");
    expect(getSubscriptionView({ status: "expired", isActive: false })).toMatchObject({ kind: "free", isExpired: true });
  });

  it("does not claim unbilled premium renews", () => {
    const sub = { status: "active", isActive: true, currentPeriodEnd: 3 };
    expect(getSubscriptionView(sub).kind).toBe("complimentary");
    expect(getPlanCardText(sub, date).dateLine).toBe("Access until D3");
  });
});

describe("getCancelText", () => {
  it("tells a free-trial user Premium stops at once and nothing was charged", () => {
    const text = getCancelText("freeTrial");
    expect(text.confirm).toBe("End trial");
    expect(text.body).toMatch(/stops straight away/);
    expect(text.body).toMatch(/not been charged/);
    expect(text.body).not.toMatch(/billing period/);
  });

  it("tells a paying user access runs to the end of the period", () => {
    expect(getCancelText("paying").body).toMatch(/until the end of your billing period/);
  });
});

describe("getTrialDaysLeft", () => {
  const now = 1_000_000_000;

  it("says 7 for a new trial even if the device clock is slightly behind", () => {
    expect(getTrialDaysLeft(now + 7 * DAY, now)).toBe(7);
    expect(getTrialDaysLeft(now + 7 * DAY, now - 60_000)).toBe(7);
  });

  it("rounds part days up and hits 0 only once ended", () => {
    expect(getTrialDaysLeft(now + 6 * DAY + DAY / 2, now)).toBe(7);
    expect(getTrialDaysLeft(now + 1000, now)).toBe(1);
    expect(getTrialDaysLeft(now, now)).toBe(0);
    expect(getTrialDaysLeft(undefined, now)).toBe(0);
  });
});
