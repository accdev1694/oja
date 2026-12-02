import { StyleSheet } from "react-native";
import { colors, spacing, borderRadius, typography } from "@/components/ui/glass";

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

export const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm,
    zIndex: 10,
  },
  row: {
    flexDirection: "row",
    gap: spacing.sm,
    zIndex: 3,
    elevation: 9,
  },

  // Shared button
  button: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.glass.background,
    borderWidth: 1,
    borderColor: colors.glass.border,
    borderRadius: borderRadius.md,
  },
  buttonPressed: {
    backgroundColor: colors.glass.backgroundActive,
  },
  buttonActive: {
    borderColor: "rgba(0, 212, 170, 0.3)",
    backgroundColor: "rgba(0, 212, 170, 0.08)",
  },
  buttonActivePressed: {
    backgroundColor: "rgba(0, 212, 170, 0.15)",
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  buttonText: {
    ...typography.labelMedium,
    color: colors.text.secondary,
  },
  storeNameText: {
    color: colors.text.primary,
    flexShrink: 1,
  },
  addItemsTextActive: {
    color: colors.accent.primary,
  },
  addItemsTextDisabled: {
    color: colors.text.disabled,
  },
  storeDot: {
    width: 8,
    height: 8,
    borderRadius: borderRadius.full,
  },
  // Button column (button + typewriter hint)
  btnColumn: {
    flex: 1,
    gap: spacing.xs,
  },

  disabledReason: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    textAlign: "center",
  },

  // Store dropdown
  backdrop: {
    position: "absolute",
    top: -1000,
    bottom: -1000,
    left: -1000,
    right: -1000,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    zIndex: 1,
  },
  dropdown: {
    maxHeight: 265,
    backgroundColor: colors.background.secondary,
    borderWidth: 1,
    borderColor: colors.glass.borderFocus,
    borderRadius: borderRadius.lg,
    overflow: "hidden",
    zIndex: 2,
    elevation: 8,
  },
  dropdownScroll: {
    maxHeight: 255,
  },
  dropdownScrollContent: {
    paddingVertical: spacing.sm,
  },
  dropdownSectionHeader: {
    ...typography.labelMedium,
    color: colors.text.tertiary,
    textTransform: "uppercase",
    letterSpacing: 1,
    fontSize: 11,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  dropdownDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.glass.border,
    marginVertical: spacing.xs,
  },
  storeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.background.secondary,
  },
  storeRowSelected: {
    backgroundColor: "rgba(0, 212, 170, 0.08)",
  },
  storeRowText: {
    ...typography.bodyLarge,
    color: colors.text.primary,
    flex: 1,
    fontSize: 15,
    marginLeft: spacing.md,
  },
  storeRowTextSelected: {
    color: colors.accent.primary,
    fontWeight: "600",
  },
});
