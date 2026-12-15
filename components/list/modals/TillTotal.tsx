/** On finishing a shop: what was paid, for when no receipt will be scanned. */

import { StyleSheet, Text, TextInput, View } from "react-native";
import { borderRadius, colors, spacing, typography } from "@/components/ui/glass";

export function TillTotal({ value, onChange, suggested }: { value: string; onChange: (text: string) => void; suggested: number }) {
  return (
    <View style={styles.box}>
      <Text style={styles.label}>Not scanning the receipt? Till total (£)</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder={suggested > 0 ? suggested.toFixed(2) : "0.00"}
        placeholderTextColor={colors.text.tertiary}
        accessibilityLabel="Till total in pounds"
      />
      <Text style={styles.hint}>It goes into your pockets. Leave it empty to record nothing.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: spacing.md, marginBottom: spacing.md },
  label: { ...typography.labelMedium, color: colors.text.secondary, marginBottom: spacing.xs },
  input: { ...typography.bodyLarge, color: colors.text.primary, backgroundColor: colors.glass.background, borderWidth: 1, borderColor: colors.glass.border, borderRadius: borderRadius.md, paddingHorizontal: spacing.md, minHeight: 48 },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, marginTop: spacing.xs },
});
