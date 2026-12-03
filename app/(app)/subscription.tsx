import {
  View,
  StyleSheet,
  ScrollView,
  Text,
  Linking,
} from "react-native";
import { useRouter, type Href} from "expo-router";
import { useQuery, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useState, useCallback } from "react";
import { safeHaptics } from "@/lib/haptics/safeHaptics";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  GlassScreen,
  GlassButton,
  GlassModal,
  SimpleHeader,
  SkeletonCard,
  colors,
  typography,
  spacing,
  useGlassAlert,
} from "@/components/ui/glass";
import { TrialBanner, ExpiredBanner } from "@/components/subscription/SubscriptionBanners";
import { CurrentPlanCard } from "@/components/subscription/CurrentPlanCard";
import { ScanRewardsCard } from "@/components/subscription/ScanRewardsCard";
import {
  PremiumValueProp,
  FeatureComparison,
  PlanOptionsList,
} from "@/components/subscription/PlanOptions";
import { getCancelText, getSubscriptionView, type SubscriptionKind, type SubscriptionLike } from "@/components/subscription/subscriptionState";
import { getTrialDaysLeft } from "@/convex/stripe/trialDays";

export default function SubscriptionScreen() {
  const router = useRouter();
  const { alert } = useGlassAlert();
  const { firstName } = useCurrentUser();
  const subscription = useQuery(api.subscriptions.getCurrentSubscription);
  const plans = useQuery(api.subscriptions.getPlans);
  const pointsBalance = useQuery(api.points.getPointsBalance);

  const createCheckout = useAction(api.stripe.createCheckoutSession);
  const cancelSub = useAction(api.stripe.cancelSubscription);
  const createPortal = useAction(api.stripe.createPortalSession);

  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  // Fixed when the dialog opens: the plan changes underneath it once cancelled
  const [cancelKind, setCancelKind] = useState<SubscriptionKind>("paying");
  const cancelText = getCancelText(cancelKind);

  const loading = subscription === undefined;
  const view = getSubscriptionView(subscription);
  const details: SubscriptionLike | null | undefined = subscription;
  const isAdmin = view.kind === "admin";
  const isPaying = view.kind === "paying";
  const isTrial = view.kind === "freeTrial";
  const trialDaysLeft = isTrial ? getTrialDaysLeft(details?.trialEndsAt) : 0;

  // Handle manage subscription (Stripe portal)
  const handleManageSubscription = useCallback(async () => {
    setPortalLoading(true);
    safeHaptics.medium();
    try {
      const result = await createPortal();
      if (result.url) {
        await Linking.openURL(result.url);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      alert("Error", message || "Failed to open portal");
    } finally {
      setPortalLoading(false);
    }
  }, [createPortal, alert]);

  // Handle Stripe checkout
  const handleCheckout = useCallback(
    async (planId: "premium_monthly" | "premium_annual") => {
      // Paying subscribers switch plans in the portal, never through a second checkout.
      if (isPaying) {
        alert(
          "Manage Subscription",
          firstName ? `${firstName}, you already have an active subscription. To switch plans, please use the 'Manage Subscription' portal.` : "You already have an active subscription. To switch plans, please use the 'Manage Subscription' portal.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Open Portal", onPress: handleManageSubscription }
          ]
        );
        return;
      }

      setCheckoutLoading(planId);
      safeHaptics.medium();
      try {
        const result = await createCheckout({ planId });
        if (result.url) {
          await Linking.openURL(result.url);
        }
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        alert("Error", message || "Failed to start checkout");
      } finally {
        setCheckoutLoading(null);
      }
    },
    [isPaying, alert, firstName, handleManageSubscription, createCheckout]
  );

  // Handle cancel subscription
  const handleCancelSubscription = useCallback(async () => {
    setCancelLoading(true);
    safeHaptics.heavy();
    try {
      await cancelSub();
      safeHaptics.warning();
      setShowCancelModal(false);
      const { doneTitle, doneBody } = getCancelText(cancelKind);
      alert(doneTitle, firstName ? `${firstName}: ${doneBody}` : doneBody);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      alert("Error", message || "Failed to cancel");
    } finally {
      setCancelLoading(false);
    }
  }, [cancelSub, alert, firstName, cancelKind]);

  if (loading) {
    return (
      <GlassScreen>
        <SimpleHeader title="Premium" showBack onBack={() => router.back()} />
        <View style={styles.loading}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </View>
      </GlassScreen>
    );
  }

  return (
    <GlassScreen>
      <SimpleHeader
        title="Premium & Rewards"
        showBack
        onBack={() => router.back()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Trial Banner */}
        {isTrial && <TrialBanner trialDaysLeft={trialDaysLeft} />}

        {/* Expired Banner */}
        {view.isExpired && <ExpiredBanner wasPaid={!!details?.stripeSubscriptionId} />}

        {/* Current Plan Card */}
        <CurrentPlanCard
          subscription={details}
          portalLoading={portalLoading}
          onManageSubscription={handleManageSubscription}
          onShowCancelModal={() => {
            setCancelKind(view.kind);
            setShowCancelModal(true);
          }}
        />

        {/* Scan Rewards */}
        <ScanRewardsCard
          pointsBalance={pointsBalance}
          isAdmin={isAdmin}
          onViewPointsHistory={() => router.push("/(app)/points-history" as Href)}
        />

        {/* Free user value prop -- hide for admins */}
        {view.kind === "free" && <PremiumValueProp />}

        {/* Feature Comparison */}
        <FeatureComparison />

        {/* Plans -- hide for admins */}
        {plans && !isAdmin && (
          <PlanOptionsList
            plans={plans}
            subscription={subscription}
            isPaying={isPaying}
            checkoutLoading={checkoutLoading}
            onCheckout={handleCheckout}
          />
        )}

        <View style={{ height: 140 }} />
      </ScrollView>

      {/* Cancel Confirmation Modal */}
      <GlassModal
        visible={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        overlayOpacity={0.7}
        contentStyle={styles.modalContent}
      >
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={48}
          color={colors.semantic.warning}
        />
        <Text style={styles.modalTitle}>{cancelText.title}</Text>
        <Text style={styles.modalBody}>{cancelText.body}</Text>
        <View style={styles.modalActions}>
          <GlassButton
            variant="secondary"
            size="md"
            onPress={() => setShowCancelModal(false)}
            style={styles.modalButton}
          >
            {cancelText.keep}
          </GlassButton>
          <GlassButton
            variant="danger"
            size="md"
            onPress={handleCancelSubscription}
            loading={cancelLoading}
            style={styles.modalButton}
          >
            {cancelText.confirm}
          </GlassButton>
        </View>
      </GlassModal>
    </GlassScreen>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  scrollView: { flex: 1 },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },

  // Modal
  modalContent: {
    alignItems: "center",
    gap: spacing.md,
  },
  modalTitle: {
    ...typography.headlineMedium,
    color: colors.text.primary,
    textAlign: "center",
  },
  modalBody: {
    ...typography.bodyMedium,
    color: colors.text.secondary,
    textAlign: "center",
    lineHeight: 22,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.md,
    width: "100%",
    marginTop: spacing.sm,
  },
  modalButton: { flex: 1 },
});
