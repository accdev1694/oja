/** On a shopping list: does what is on it fit what is left in its pockets? */


import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "convex/react";

import { GlassCard, colors, spacing, typography } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatPence } from "@/convex/lib/money/pence";
import { useToday } from "./useToday";
import { TextButton } from "./ui";

export function PocketCheck({ listId }: { listId: Id<"shoppingLists"> }) {
  const router = useRouter();
  const today = useToday();
  const check = useQuery(api.money.shopping.listCheck, { listId, today });
  // Nothing to say until the user has pockets and the list has priced items
  if (!check || check.length === 0) return null;

  return (
    <GlassCard style={styles.card}>
      {check.map((line) => {
        const over = line.afterPence < 0;
        return (
          <View key={line.pocketId} style={styles.block}>
            <Text style={[styles.text, over && { color: colors.accent.warning }]}>
              {over
                ? `This list is ${formatPence(-line.afterPence)} more than is left in ${line.name} (${formatPence(line.leftPence)}).`
                : `${line.name}: ${formatPence(line.listPence)} of ${formatPence(line.leftPence)} left. ${formatPence(line.afterPence)} to spare.`}
            </Text>
            {line.trolleyPence > 0 ? (
              <Text style={styles.small}>
                In your trolley {formatPence(line.trolleyPence)}, still to get {formatPence(line.listPence - line.trolleyPence)}.
              </Text>
            ) : null}
            {over && line.deferred.length ? (
              <Text style={styles.small}>
                {line.shortPence > 0 ? "Leave for later: " : "To fit, leave for later: "}
                {line.deferred.slice(0, 4).map((d) => `${d.name} (${formatPence(d.pence)})`).join(", ")}
              </Text>
            ) : null}
          </View>
        );
      })}
      <TextButton label="Open pockets" iconName="wallet-outline" color={colors.semantic.pockets} onPress={() => router.push("/(app)/(tabs)/pockets" as never)} />
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: spacing.lg, marginBottom: spacing.md },
  block: { marginBottom: spacing.sm },
  text: { ...typography.bodyMedium, color: colors.text.primary },
  small: { ...typography.bodySmall, color: colors.text.secondary, marginTop: spacing.xs },
});
