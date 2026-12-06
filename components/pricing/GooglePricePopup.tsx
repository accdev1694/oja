import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import { borderRadius, colors, spacing, typography } from "@/components/ui/glass";
import { popupPlacement } from "@/lib/list/popupPlacement";

/** Web pages only: other schemes would hand the user to another app. */
const staysHere = ({ url }: { url: string }) => url.startsWith("https://") || url === "about:blank";

/**
 * Google's own page in a small panel over the current screen. The app puts
 * nothing into the page and reads nothing out of it.
 */
export function GooglePricePopup({ url, link, onClose }: { url: string; link: { top: number; height: number }; onClose: () => void }) {
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(screen.height);
  const place = popupPlacement(link, height, insets);

  // Not status bar translucent, like the modal underneath, so the link's position means the same in both
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)} />
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close price search" />
      <View style={[styles.panel, place]}>
        <View style={styles.bar}>
          <Text style={styles.title}>Google</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <MaterialCommunityIcons name="close" size={22} color={colors.text.primary} />
          </Pressable>
        </View>
        {failed ? (
          <Text style={styles.failed}>Could not load the search. Check your connection and try again.</Text>
        ) : (
          <WebView
            source={{ uri: url }}
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={staysHere}
            setSupportMultipleWindows={false}
            onError={() => setFailed(true)}
            startInLoadingState
            renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} color={colors.accent.primary} />}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0, 0, 0, 0.45)" },
  panel: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    overflow: "hidden",
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.glass.border,
    backgroundColor: "#1B2845",
  },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  title: { ...typography.labelMedium, color: colors.text.primary },
  failed: { ...typography.bodySmall, color: colors.text.secondary, textAlign: "center", padding: spacing.md },
});
