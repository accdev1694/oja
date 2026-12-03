import { test } from "@playwright/test";

/** Suite 9 cases that need real Stripe or backend state, so they are skipped. */
test.describe("9. Subscription & Payments (skipped)", () => {
  // ── 9.8 Skipped Tests (Backend / Stripe Integration) ──────

  test("9.22 TC-SUBS-001 — view free plan features (requires no subscription)", async () => {
    test.skip(true, "Requires user with no subscription — E2E user has trial");
  });

  test("9.23 TC-SUBS-003 — expired subscription banner (requires expired trial)", async () => {
    test.skip(true, "Requires expired trial state — cannot manipulate in E2E");
  });

  test("9.24 TC-SUBS-004 — cancelled subscription banner", async () => {
    test.skip(
      true,
      "Requires cancelled subscription state — cannot manipulate in E2E"
    );
  });

  test("9.25 TC-SUBS-006 — Stripe checkout flow (requires Stripe)", async () => {
    test.skip(true, "Stripe checkout requires real payment integration");
  });

  test("9.26 TC-SUBS-007 — Stripe webhook activates premium (backend only)", async () => {
    test.skip(true, "Backend mutation test — covered by unit tests");
  });

  test("9.27 TC-SUBS-008 — Stripe checkout cancelled (requires Stripe)", async () => {
    test.skip(true, "Stripe cancellation flow requires external browser");
  });

  test("9.28 TC-SUBS-009 — manage subscription via Stripe portal", async () => {
    test.skip(true, "Stripe portal requires active paid subscription");
  });

  test("9.29 TC-SUBS-010 — confirm cancel subscription or end trial", async () => {
    test.skip(
      true,
      "Confirming is destructive; the End trial dialog is covered in 9.5b"
    );
  });

  test("9.30 TC-SUBS-011 — trial auto-starts on onboarding (backend only)", async () => {
    test.skip(true, "Backend mutation test — covered by unit tests");
  });

  test("9.31 TC-SUBS-012 — trial expiry reverts to free (cron job)", async () => {
    test.skip(true, "Cron job test — cannot trigger from E2E");
  });

  test("9.32 TC-SUBS-013 — admin bypass as premium_annual (backend only)", async () => {
    test.skip(true, "Backend query test — covered by unit tests");
  });

  test("9.33 TC-SUBS-014 — duplicate trial prevention (backend only)", async () => {
    test.skip(true, "Backend mutation test — covered by unit tests");
  });
});
