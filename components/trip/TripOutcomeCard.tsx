import { Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { GlassCard, colors } from "@/components/ui/glass";
import { styles } from "./tripSummaryScreenStyles";

/** The headline of a finished trip: saved, over budget, or simply complete. */
export function TripOutcomeCard({
  budget,
  savedMoney,
  difference,
  percentSaved,
  completedDate,
}: {
  budget: number;
  savedMoney: boolean;
  difference: number;
  percentSaved: number;
  completedDate: string;
}) {
  return (
    <>
    {budget > 0 ? (
      savedMoney ? (
        <GlassCard variant="bordered" accentColor={colors.semantic.success} style={styles.section}>
          <View style={styles.outcomeHeader}>
            <MaterialCommunityIcons
              name="trophy"
              size={48}
              color={colors.semantic.success}
            />
            <Text style={styles.outcomeTitle}>
              Saved £{Math.abs(difference).toFixed(2)}
            </Text>
            <Text style={styles.outcomeSubtitle}>
              {percentSaved.toFixed(0)}% under budget
            </Text>
          </View>
        </GlassCard>
      ) : (
        <GlassCard variant="bordered" accentColor={colors.semantic.warning} style={styles.section}>
          <View style={styles.outcomeHeader}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={48}
              color={colors.semantic.warning}
            />
            <Text style={[styles.outcomeTitle, { color: colors.semantic.warning }]}>
              Over by £{Math.abs(difference).toFixed(2)}
            </Text>
            <Text style={styles.outcomeSubtitle}>
              {Math.abs(percentSaved).toFixed(0)}% over budget
            </Text>
          </View>
        </GlassCard>
      )
    ) : (
      <GlassCard variant="bordered" accentColor={colors.accent.primary} style={styles.section}>
        <View style={styles.outcomeHeader}>
          <MaterialCommunityIcons
            name="check-circle"
            size={48}
            color={colors.accent.primary}
          />
          <Text style={[styles.outcomeTitle, { color: colors.accent.primary }]}>
            Trip Complete
          </Text>
          <Text style={styles.outcomeSubtitle}>{completedDate}</Text>
        </View>
      </GlassCard>
    )}

    </>
  );
}
