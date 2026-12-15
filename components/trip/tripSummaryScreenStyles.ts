import { StyleSheet } from "react-native";
import { colors, typography, spacing } from "@/components/ui/glass";

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.lg,
  },
  errorText: {
    ...typography.headlineMedium,
    color: colors.semantic.danger,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  section: {
    marginBottom: spacing.md,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.labelLarge,
    color: colors.text.primary,
  },

  // Outcome card
  outcomeHeader: {
    alignItems: "center",
    paddingVertical: spacing.lg,
  },
  outcomeTitle: {
    ...typography.displaySmall,
    color: colors.semantic.success,
    marginTop: spacing.md,
    textAlign: "center",
    fontWeight: "700",
  },
  outcomeSubtitle: {
    ...typography.bodyMedium,
    color: colors.text.secondary,
    marginTop: spacing.xs,
    textAlign: "center",
  },

  // Rows
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.glass.border,
  },
  highlightRow: {
    backgroundColor: colors.glass.background,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    marginTop: spacing.xs,
    borderBottomWidth: 0,
  },
  rowLabel: {
    ...typography.bodyMedium,
    color: colors.text.secondary,
  },
  rowValue: {
    ...typography.labelMedium,
    color: colors.text.primary,
    fontWeight: "600",
  },

  // Items
  itemList: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  itemName: {
    ...typography.bodyMedium,
    color: colors.text.primary,
    flex: 1,
  },
  itemChecked: {
    color: colors.text.tertiary,
    textDecorationLine: "line-through",
  },
  itemPrice: {
    ...typography.labelSmall,
    color: colors.text.secondary,
    fontWeight: "600",
  },

  // Points
  pointsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  pointsIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: `${colors.accent.secondary}15`,
    justifyContent: "center",
    alignItems: "center",
  },
  pointsText: {
    flex: 1,
  },
  pointsTitle: {
    ...typography.headlineSmall,
    color: colors.accent.secondary,
    fontWeight: "700",
  },
  pointsSubtitle: {
    ...typography.bodySmall,
    color: colors.text.secondary,
  },

  // Status badge
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 12,
  },
  statusText: {
    ...typography.labelSmall,
    fontWeight: "600",
  },

  // Scan receipt prompt
  scanReceiptRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  scanReceiptIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: `${colors.accent.primary}15`,
    justifyContent: "center",
    alignItems: "center",
  },
  scanReceiptText: {
    flex: 1,
  },
  scanReceiptTitle: {
    ...typography.labelLarge,
    color: colors.text.primary,
    fontWeight: "600",
  },
  scanReceiptDesc: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    marginTop: 2,
  },

  // Restock options
  restockOptions: {
    flexDirection: "row",
    gap: 0,
  },
  restockOption: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.md,
    gap: spacing.xs,
  },
  restockOptionDone: {
    opacity: 0.7,
  },
  restockLabel: {
    ...typography.labelMedium,
    color: colors.text.primary,
    fontWeight: "600",
  },
  restockDesc: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    textAlign: "center",
  },
  restockDivider: {
    width: 1,
    backgroundColor: colors.glass.border,
    marginVertical: spacing.sm,
  },

  bottomSpacer: {
    height: 140,
  },
});
