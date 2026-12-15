/** What open shopping lists are about to take from a pocket. Nothing is deducted. */

import { StyleSheet, Text } from "react-native";
import { colors, typography } from "@/components/ui/glass";
import { formatPence } from "@/convex/lib/money/pence";

export function Planned({ plans, pocketId, leftPence }: {
  plans: { pocketId: string; pence: number; lists: number }[] | undefined;
  pocketId: string;
  leftPence?: number;
}) {
  const plan = plans?.find((p) => p.pocketId === pocketId);
  if (!plan) return null;
  const after = leftPence === undefined ? undefined : leftPence - plan.pence;
  return (
    <Text style={styles.text}>
      {formatPence(plan.pence)} planned on {plan.lists} list{plan.lists === 1 ? "" : "s"}
      {after === undefined ? "" : after < 0 ? `, ${formatPence(-after)} more than is left` : `, ${formatPence(after)} after`}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { ...typography.bodySmall, color: colors.text.secondary },
});
