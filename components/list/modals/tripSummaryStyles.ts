import { StyleSheet } from "react-native";
import { borderRadius, colors, typography, spacing } from "@/components/ui/glass";

export const styles = StyleSheet.create({
  loadingBackdrop: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, backgroundColor: "rgba(13,21,40,0.85)" },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.xl,
    paddingBottom: spacing["3xl"],
  },

  // ── Header ──────────────────────────────────────────
  header: {
    alignItems: "center",
    marginBottom: spacing["2xl"],
  },
  headerIconContainer: {
    width: 72,
    height: 72,
    borderRadius: borderRadius.full,
    backgroundColor: `${colors.accent.primary}15`,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  headerTitle: {
    ...typography.headlineLarge,
    color: colors.text.primary,
    marginBottom: spacing.xs,
    width: "100%",
    textAlign: "center",
  },
  headerSubtitle: {
    ...typography.bodyMedium,
    color: colors.text.secondary,
    width: "100%",
    textAlign: "center",
  },

  // ── Stats Row ───────────────────────────────────────
  statsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.glass.background,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glass.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    alignItems: "center",
  },
  statValue: {
    ...typography.numberSmall,
    color: colors.text.primary,
    marginBottom: 2,
  },
  statLabel: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
  },

  // ── Budget Result ───────────────────────────────────
  budgetResult: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  budgetUnder: {
    backgroundColor: `${colors.semantic.success}12`,
    borderColor: `${colors.semantic.success}30`,
  },
  budgetOver: {
    backgroundColor: `${colors.semantic.danger}12`,
    borderColor: `${colors.semantic.danger}30`,
  },
  budgetOnTarget: {
    backgroundColor: `${colors.accent.primary}12`,
    borderColor: `${colors.accent.primary}30`,
  },
  budgetResultText: {
    ...typography.labelLarge,
    flex: 1,
  },
  budgetUnderText: {
    color: colors.semantic.success,
  },
  budgetOverText: {
    color: colors.semantic.danger,
  },
  budgetOnTargetText: {
    color: colors.accent.primary,
  },

  // ── Savings Callout ─────────────────────────────────
  savingsCallout: {
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.xs,
  },
  savingsText: {
    ...typography.bodyMedium,
    fontWeight: "500",
  },
  savingsPositive: {
    color: colors.semantic.success,
  },
  savingsNegative: {
    color: colors.semantic.danger,
  },

  // ── Store Breakdown ─────────────────────────────────
  storeBreakdown: {
    backgroundColor: colors.glass.background,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glass.border,
    padding: spacing.lg,
    marginBottom: spacing.xl,
  },
  storeBreakdownHeader: {
    ...typography.labelMedium,
    color: colors.text.secondary,
    marginBottom: spacing.md,
  },
  storeBreakdownRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  storeBreakdownDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent.primary,
  },
  storeBreakdownLabel: {
    ...typography.bodyMedium,
    color: colors.text.primary,
    flex: 1,
  },

  // ── Unchecked Items ─────────────────────────────────
  uncheckedSection: {
    backgroundColor: colors.glass.background,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glass.border,
    padding: spacing.lg,
    marginBottom: spacing.xl,
  },
  uncheckedHeader: {
    ...typography.labelMedium,
    color: colors.text.secondary,
    marginBottom: spacing.md,
  },
  uncheckedItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.glass.border,
  },
  uncheckedItemInfo: {
    flex: 1,
    marginRight: spacing.sm,
  },
  uncheckedItemName: {
    ...typography.bodyMedium,
    color: colors.text.primary,
  },
  uncheckedItemPrice: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    marginTop: 2,
  },
  uncheckedItemActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  uncheckedActionBtn: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.md,
    backgroundColor: colors.glass.backgroundHover,
    justifyContent: "center",
    alignItems: "center",
  },
  uncheckedNote: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    marginTop: spacing.md,
    fontStyle: "italic",
  },

  // ── Pantry Note ─────────────────────────────────────
  pantryNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.md,
  },
  pantryNoteText: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    flex: 1,
  },

  // ── Actions ─────────────────────────────────────────
  actionsContainer: {
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: 75,
    borderTopWidth: 1,
    borderTopColor: colors.glass.border,
    backgroundColor: colors.background.primary,
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
  },
});
