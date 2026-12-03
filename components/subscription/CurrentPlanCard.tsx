import { View, Text, StyleSheet, Pressable } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  GlassCard,
  GlassButton,
  AnimatedSection,
  colors,
  typography,
  spacing,
} from "@/components/ui/glass";
import { getPlanCardText, getSubscriptionView, type SubscriptionLike } from "./subscriptionState";

export function CurrentPlanCard({
  subscription,
  portalLoading,
  onManageSubscription,
  onShowCancelModal,
}: {
  subscription: SubscriptionLike | null | undefined;
  portalLoading: boolean;
  onManageSubscription: () => void;
  onShowCancelModal: () => void;
}) {
  const { kind, isCancelScheduled } = getSubscriptionView(subscription);
  const { title, status, dateLine } = getPlanCardText(subscription);
  const isAdmin = kind === "admin";
  const hasAccess = kind !== "free";

  return (
    <AnimatedSection animation="fadeInDown" duration={400} delay={100}>
      <GlassCard style={styles.planCard}>
        <View style={styles.planHeader}>
          <MaterialCommunityIcons
            name={isAdmin ? "shield-crown" : hasAccess ? "crown" : "crown-outline"}
            size={32}
            color={
              isAdmin ? colors.semantic.danger : hasAccess ? colors.accent.secondary : colors.text.tertiary
            }
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.planName}>{title}</Text>
            <Text style={styles.planStatus}>{status}</Text>
            {dateLine && <Text style={styles.periodEnd}>{dateLine}</Text>}
          </View>
        </View>

        {kind === "freeTrial" && (
          <View style={[styles.planActions, styles.trialActions]}>
            <Pressable onPress={onShowCancelModal} style={styles.cancelLink}>
              <Text style={styles.cancelLinkText}>End trial</Text>
            </Pressable>
          </View>
        )}

        {/* Only a bought subscription has anything to manage */}
        {kind === "paying" && (
          <View style={styles.planActions}>
            <GlassButton
              variant="secondary"
              size="sm"
              icon="cog-outline"
              onPress={onManageSubscription}
              loading={portalLoading}
            >
              Manage Subscription
            </GlassButton>
            {!isCancelScheduled && (
              <Pressable
                onPress={onShowCancelModal}
                style={styles.cancelLink}
              >
                <Text style={styles.cancelLinkText}>Cancel</Text>
              </Pressable>
            )}
          </View>
        )}
      </GlassCard>
    </AnimatedSection>
  );
}

const styles = StyleSheet.create({
  planCard: { marginBottom: spacing.md },
  planHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  planName: {
    ...typography.headlineMedium,
    color: colors.text.primary,
  },
  planStatus: {
    ...typography.bodyMedium,
    color: colors.text.tertiary,
  },
  periodEnd: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    marginTop: 2,
  },
  planActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.glass.border,
  },
  trialActions: { justifyContent: "flex-end" },
  cancelLink: { padding: spacing.sm },
  cancelLinkText: {
    ...typography.bodyMedium,
    color: colors.semantic.danger,
    fontWeight: "600",
  },
});
