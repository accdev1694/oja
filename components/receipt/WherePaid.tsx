/** After a receipt is saved: which pockets paid, with a way to correct it. */

import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useQuery } from "convex/react";

import { GlassCard, colors, spacing, typography } from "@/components/ui/glass";
import type { Choice } from "@/components/money/AddEntryModal";
import { EntryModal } from "@/components/money/EntryModal";
import { Row, TextButton } from "@/components/money/ui";
import { useToday } from "@/components/money/useToday";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatPence } from "@/convex/lib/money/pence";

export function WherePaid({ receiptId }: { receiptId: Id<"receipts"> }) {
  const today = useToday();
  const spend = useQuery(api.money.shop.receiptSpend, { receiptId, today });
  const overview = useQuery(api.money.overview.overview, spend ? { today, spaceId: spend.spaceId } : "skip");
  const [changing, setChanging] = useState(false);
  // No pockets, or the spend is still being filed: it appears when ready
  if (!spend) return null;

  const choices: Choice[] = overview?.ready
    ? overview.pockets.map((p) => ({
        pocketId: p.pocketId, name: p.name, icon: p.icon, color: p.color, templateKey: p.templateKey,
        leftPence: p.leftPence, uncapped: p.uncapped, archived: p.archived,
      }))
    : [];

  return (
    <GlassCard style={styles.card}>
      <Text style={styles.heading}>Where this went</Text>
      {spend.parts.map((part, index) => (
        <View key={index} style={styles.row}>
          <Text style={[styles.name, part.color ? { color: part.color } : null]}>{part.name}</Text>
          <Text style={styles.figure}>
            {formatPence(part.pence)}
            {part.leftPence === undefined ? "" : part.leftPence < 0 ? ` · ${formatPence(-part.leftPence)} over` : ` · ${formatPence(part.leftPence)} left`}
          </Text>
        </View>
      ))}
      {choices.length ? <TextButton label="Change" iconName="pencil-outline" onPress={() => setChanging(true)} /> : null}
      <EntryModal spaceId={spend.spaceId} entry={changing && choices.length ? (spend.entry as Row) : null} pockets={choices} onClose={() => setChanging(false)} />
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md, gap: spacing.xs },
  heading: { ...typography.headlineSmall, color: colors.text.primary },
  row: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  name: { ...typography.bodyMedium, color: colors.text.primary },
  figure: { ...typography.bodyMedium, color: colors.text.secondary },
});
