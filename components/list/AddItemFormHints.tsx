import { View, Text, ActivityIndicator } from "react-native";
import { colors } from "@/components/ui/glass";
import { styles } from "./addItemForm.styles";

export function AddItemFormHints({
  cheapest,
  isEstimating,
}: {
  cheapest: { price: number; storeName: string; confidence?: number } | undefined;
  isEstimating: boolean;
}) {
  return (
    <>
      {cheapest && (
        <Text style={styles.priceHint}>
          {cheapest.confidence != null && cheapest.confidence < 0.1
            ? `~£${cheapest.price.toFixed(2)} est.`
            : `Based on £${cheapest.price.toFixed(2)} at ${cheapest.storeName}`}
        </Text>
      )}
      {isEstimating && (
        <View style={styles.estimatingContainer}>
          <ActivityIndicator size="small" color={colors.accent.primary} />
          <Text style={styles.estimatingText}>Getting price estimate...</Text>
        </View>
      )}
    </>
  );
}
