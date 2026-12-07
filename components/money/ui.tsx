/** Small parts shared by the pockets screens. */

import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { borderRadius, colors, spacing, typography } from "@/components/ui/glass";
import { haptic } from "@/lib/haptics/safeHaptics";
import { formatPence } from "@/convex/lib/money/pence";

export type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

export const icon = (name: string) => (name in MaterialCommunityIcons.glyphMap ? (name as IconName) : "wallet-outline");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

export const errorText = (error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  // Convex wraps a thrown message in its own preamble
  return message.match(/Uncaught Error: ([^\n]+)/)?.[1]?.trim() ?? "Something went wrong. Please try again.";
};

export function Bar({ spent, limit, color }: { spent: number; limit: number; color: string }) {
  const share = limit > 0 ? Math.min(1, Math.max(0, spent / limit)) : 0;
  const tone = limit > 0 && spent > limit ? colors.budget.exceeded : share > 0.85 ? colors.budget.caution : color;
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}>
      <View style={[styles.fill, { width: `${share * 100}%`, backgroundColor: tone }]} />
    </View>
  );
}

export function Chip({ label, selected, color = colors.accent.primary, onPress, iconName }: {
  label: string; selected: boolean; color?: string; onPress: () => void; iconName?: string;
}) {
  return (
    <Pressable
      onPress={() => { haptic("light"); onPress(); }}
      style={[styles.chip, selected && { borderColor: color, backgroundColor: `${color}26` }]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {iconName ? <MaterialCommunityIcons name={icon(iconName)} size={14} color={color} /> : null}
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput {...input} style={[styles.input, input.style]} placeholderTextColor={colors.text.tertiary} accessibilityLabel={label} />
    </View>
  );
}

export function TextButton({ label, onPress, iconName, color = colors.accent.primary }: {
  label: string; onPress: () => void; iconName?: IconName; color?: string;
}) {
  return (
    <Pressable onPress={() => { haptic("light"); onPress(); }} hitSlop={8} style={styles.textButton} accessibilityRole="button">
      {iconName ? <MaterialCommunityIcons name={iconName} size={16} color={color} /> : null}
      <Text style={[styles.textButtonLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

export interface Row {
  _id: string;
  day: string;
  direction: "in" | "out";
  pence: number;
  merchant: string;
  parts: { pocketId?: string; pence: number }[];
  transfer?: boolean;
  source: "manual" | "receipt" | "import" | "bank";
  receiptId?: string;
  /** The receipt behind it is the viewer's own, so they can open it */
  ownReceipt?: boolean;
  /** In a joint space: who added it */
  addedByName?: string;
}

export interface PocketName {
  pocketId: string;
  name: string;
  color: string;
}

/** One line of the ledger: who, when, which pockets paid, and how much. */
export function EntryRow({ entry, pockets, onPress, only }: { entry: Row; pockets: PocketName[]; onPress: () => void; only?: string }) {
  const names = entry.parts.map((p) => pockets.find((k) => k.pocketId === p.pocketId)?.name ?? "Not sorted");
  const unsorted = entry.direction === "out" && !entry.transfer && entry.parts.some((p) => !p.pocketId);
  const where = entry.transfer ? "Between my accounts" : entry.direction === "in" && !names.length ? "Income" : [...new Set(names)].join(" + ");
  // Inside one pocket only its share of a split spend is shown
  const pence = only ? entry.parts.filter((p) => p.pocketId === only).reduce((sum, p) => sum + p.pence, 0) : entry.pence;
  return (
    <Pressable onPress={onPress} style={styles.row} accessibilityRole="button">
      <View style={styles.rowText}>
        <Text style={styles.merchant} numberOfLines={1}>{entry.merchant}</Text>
        <Text style={[styles.meta, unsorted && { color: colors.accent.warning }]} numberOfLines={1}>
          {shortDay(entry.day)} · {where}{entry.receiptId ? " · receipt" : ""}{entry.addedByName ? ` · ${entry.addedByName}` : ""}
        </Text>
      </View>
      <Text style={[styles.amount, entry.direction === "in" && { color: colors.accent.success }]}>
        {entry.direction === "in" ? "+" : "-"}{formatPence(pence)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: 4, backgroundColor: colors.glass.background, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.glass.border },
  chipText: { ...typography.labelMedium, color: colors.text.primary },
  field: { marginBottom: spacing.md },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.xs },
  input: { ...typography.bodyMedium, color: colors.text.primary, backgroundColor: colors.glass.background, borderWidth: 1, borderColor: colors.glass.border, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, minHeight: 48 },
  textButton: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xs },
  textButtonLabel: { ...typography.labelMedium },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.glass.border },
  rowText: { flex: 1 },
  merchant: { ...typography.bodyMedium, color: colors.text.primary },
  meta: { ...typography.bodySmall, color: colors.text.tertiary },
  amount: { ...typography.labelLarge, color: colors.text.primary },
});
