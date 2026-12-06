import { useEffect, useRef, useState } from "react";
import { Keyboard, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useQuery } from "convex/react";

import { colors, spacing, typography } from "@/components/ui/glass";
import { GooglePricePopup } from "./GooglePricePopup";
import { api } from "@/convex/_generated/api";
import { getStoreInfoSafe, normalizeStoreName } from "@/convex/lib/storeNormalizer";
import { haptic } from "@/lib/haptics/safeHaptics";
import { googlePriceSearch } from "@/lib/list/googlePriceSearch";

function shopName(raw: string | undefined) {
  if (!raw) return undefined;
  const id = normalizeStoreName(raw);
  return (id && getStoreInfoSafe(id)?.displayName) || raw;
}

/** Long enough for the keyboard to leave and the screen to settle */
const SETTLE = 250;

/**
 * Shows Google's own results page over this screen. Nothing is read back:
 * the user types whatever price they choose.
 */
export function GooglePriceCheck({ name, brand, size, storeName }: { name: string; brand?: string; size?: string; storeName?: string }) {
  const user = useQuery(api.users.getCurrent);
  const link = useRef<View>(null);
  const [shown, setShown] = useState<{ url: string; link: { top: number; height: number } } | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!name.trim()) return null;

  function open() {
    haptic("light");
    const shop = shopName(storeName || user?.storePreferences?.defaultStore);
    const url = googlePriceSearch({ name, brand, size, shop });
    // The web has no in-page browser view, so it gets a new tab
    if (Platform.OS === "web") {
      Linking.openURL(url).catch((error) => console.warn("Could not open the price search:", error));
      return;
    }
    const wait = Keyboard.isVisible() ? SETTLE : 0;
    Keyboard.dismiss();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => link.current?.measureInWindow((_x, top, _width, height) => setShown({ url, link: { top, height } })), wait);
  }

  return (
    <View style={styles.wrap} ref={link} collapsable={false}>
      <Pressable onPress={open} style={styles.button} hitSlop={8} accessibilityRole="link" accessibilityLabel="Check price on Google">
        <MaterialCommunityIcons name="google" size={16} color={colors.accent.primary} />
        <Text style={styles.label}>Check price on Google</Text>
      </Pressable>
      <Text style={styles.hint}>Read the price there, then type it in.</Text>
      {shown ? <GooglePricePopup url={shown.url} link={shown.link} onClose={() => setShown(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", marginBottom: spacing.sm },
  button: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xs },
  label: { ...typography.labelMedium, color: colors.accent.primary },
  hint: { ...typography.bodySmall, color: colors.text.tertiary, textAlign: "center" },
});
