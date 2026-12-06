import { Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useQuery } from "convex/react";
import * as WebBrowser from "expo-web-browser";

import { colors, spacing, typography, useGlassAlert } from "@/components/ui/glass";
import { api } from "@/convex/_generated/api";
import { getStoreInfoSafe, normalizeStoreName } from "@/convex/lib/storeNormalizer";
import { haptic } from "@/lib/haptics/safeHaptics";
import { googlePriceSearch } from "@/lib/list/googlePriceSearch";

function shopName(raw: string | undefined) {
  if (!raw) return undefined;
  const id = normalizeStoreName(raw);
  return (id && getStoreInfoSafe(id)?.displayName) || raw;
}

/**
 * Opens Google's own results page in a browser window. Nothing is read back:
 * the user types whatever price they choose.
 */
export function GooglePriceCheck({ name, brand, size, storeName }: { name: string; brand?: string; size?: string; storeName?: string }) {
  const user = useQuery(api.users.getCurrent);
  const { alert } = useGlassAlert();

  if (!name.trim()) return null;

  async function open() {
    haptic("light");
    const shop = shopName(storeName || user?.storePreferences?.defaultStore);
    try {
      await WebBrowser.openBrowserAsync(googlePriceSearch({ name, brand, size, shop }));
    } catch (error) {
      console.warn("Could not open the price search:", error);
      alert("Error", "Could not open the browser.");
    }
  }

  return (
    <View style={styles.wrap}>
      <Pressable onPress={open} style={styles.button} hitSlop={8} accessibilityRole="link" accessibilityLabel="Check price on Google">
        <MaterialCommunityIcons name="open-in-new" size={16} color={colors.accent.primary} />
        <Text style={styles.label}>Check price on Google</Text>
      </Pressable>
      <Text style={styles.hint}>Read the price there, then type it in.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", marginBottom: spacing.sm },
  button: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xs },
  label: { ...typography.labelMedium, color: colors.accent.primary },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, textAlign: "center" },
});
