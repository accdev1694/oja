import { Linking, Pressable, StyleSheet, Text } from "react-native";
import { colors, typography, spacing } from "@/components/ui/glass";

const SOURCE = "https://prices.openfoodfacts.org";

/** The credit the Open Database License asks for, as some estimates use this data. */
export function OpenPricesCredit() {
  return (
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(SOURCE).catch(() => {})} style={styles.row}>
      <Text style={styles.text}>Some price estimates use data from Open Prices by Open Food Facts, under the Open Database License.</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: spacing.md },
  text: { ...typography.bodySmall, color: colors.text.tertiary, textAlign: "center" },
});
