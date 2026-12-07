/** A few plain-English notes on how the money is going. */

import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "convex/react";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { GlassCard, colors, spacing, typography } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import type { Tone } from "@/convex/lib/money/insights";
import { useMoneySpace } from "./space";
import type { IconName } from "./ui";

const LOOK: Record<Tone, { icon: IconName; color: string }> = {
  good: { icon: "party-popper", color: colors.accent.success },
  watch: { icon: "alert-circle-outline", color: colors.budget.caution },
  bad: { icon: "alert-octagon-outline", color: colors.budget.exceeded },
  tip: { icon: "lightbulb-on-outline", color: colors.semantic.pockets },
};

export function Insights({ today }: { today: string }) {
  const router = useRouter();
  const spaceId = useMoneySpace();
  const items = useQuery(api.money.insightsQuery.insights, { today, spaceId });
  if (!items || items.length === 0) return null;
  return (
    <View style={styles.list}>
      <Text style={styles.heading}>Insights</Text>
      {items.map((item) => {
        const look = LOOK[item.tone];
        return (
          <Pressable
            key={item.key}
            disabled={!item.pocketId}
            onPress={() => item.pocketId && router.push(`/pocket/${item.pocketId}` as never)}
            accessibilityRole={item.pocketId ? "button" : "text"}
          >
            <GlassCard>
              <View style={styles.row}>
                <MaterialCommunityIcons name={look.icon} size={22} color={look.color} />
                <View style={styles.text}>
                  <Text style={styles.title}>{item.title}</Text>
                  <Text style={styles.body}>{item.body}</Text>
                  {item.basis ? <Text style={styles.basis}>Based on: {item.basis}</Text> : null}
                </View>
              </View>
            </GlassCard>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  heading: { ...typography.headlineSmall, color: colors.text.primary },
  row: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  text: { flex: 1, gap: spacing.xs },
  title: { ...typography.labelLarge, color: colors.text.primary },
  body: { ...typography.bodySmall, color: colors.text.secondary },
  basis: { ...typography.bodySmall, color: colors.text.tertiary },
});
