import { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { GlassButton, colors, typography, spacing } from "@/components/ui/glass";

interface AddSideButtonProps {
  isReading: boolean;
  /** Resolves to a message when the side could not be read */
  onPress: () => Promise<string | null>;
}

export function AddSideButton({ isReading, onPress }: AddSideButtonProps) {
  const [error, setError] = useState<string | null>(null);

  async function handlePress() {
    setError(null);
    setError(await onPress());
  }

  return (
    <View style={styles.container}>
      <GlassButton variant="secondary" size="sm" icon="camera-plus" loading={isReading} disabled={isReading} onPress={handlePress}>
        {isReading ? "Reading both sides..." : "Add another side"}
      </GlassButton>
      <Text style={[styles.hint, error ? styles.error : null]}>
        {error ?? "Snap the side showing the name or size. The details below are read again."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: spacing.md, gap: spacing.xs },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, textAlign: "center" },
  error: { color: colors.semantic.danger },
});
