import { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
} from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { safeHaptics } from "@/lib/haptics/safeHaptics";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import {
  GlassScreen,
  GlassCard,
  GlassButton,
  colors,
  typography,
  spacing,
  animations,
  useGlassAlert,
} from "@/components/ui/glass";

export default function StoreSelectionScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ country?: string; cuisines?: string }>();

  const cuisineList = params.cuisines?.split(",").filter(Boolean) ?? [];

  // Fetch stores split by cuisine relevance
  const storeData = useQuery(api.stores.getForCuisines, { cuisines: cuisineList });
  const setStorePreferences = useMutation(api.stores.setUserPreferences);

  const { alert } = useGlassAlert();
  const [selectedStores, setSelectedStores] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  function toggleStore(storeId: string) {
    safeHaptics.light();

    setSelectedStores((prev) => {
      if (prev.includes(storeId)) {
        return prev.filter((id) => id !== storeId);
      }
      return [...prev, storeId];
    });
  }

  async function handleContinue() {
    if (selectedStores.length === 0) {
      safeHaptics.warning();
      return;
    }

    setIsSaving(true);

    try {
      await setStorePreferences({
        favorites: selectedStores,
      });

      safeHaptics.success();
      router.push({
        pathname: "/onboarding/pantry-seeding",
        params: {
          country: params.country || "United Kingdom",
          cuisines: params.cuisines || "british",
        },
      });
    } catch (error) {
      console.error("Failed to save store preferences:", error);
      safeHaptics.error();
      alert("Error", "Failed to save store preferences. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }

  function handleSkip() {
    safeHaptics.light();
    router.push({
      pathname: "/onboarding/pantry-seeding",
      params: {
        country: params.country || "United Kingdom",
        cuisines: params.cuisines || "british",
      },
    });
  }

  // Loading state
  if (!storeData) {
    return (
      <GlassScreen>
        <View style={styles.loadingContainer}>
          <View style={styles.loadingIconContainer}>
            <MaterialCommunityIcons
              name="store"
              size={48}
              color={colors.accent.primary}
            />
          </View>
          <ActivityIndicator size="large" color={colors.accent.primary} style={styles.spinner} />
          <Text style={styles.loadingText}>Loading stores...</Text>
        </View>
      </GlassScreen>
    );
  }

  const PINNED_BUTTON_HEIGHT = 64 + 48 + spacing.md * 2 + spacing.sm; // primary + ghost + padding + gap

  return (
    <GlassScreen>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: PINNED_BUTTON_HEIGHT + insets.bottom + spacing.md,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <Text style={styles.title}>Where do you usually shop?</Text>

        {/* Section Header */}
        <View style={styles.sectionHeader}>
          <Text style={styles.description}>
            Select your favourite stores - we&apos;ll track prices and show you the best deals
          </Text>
        </View>

        {/* Recommended Specialty Stores */}
        {storeData.recommended.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Recommended for your cuisines</Text>
            <View style={styles.storeGrid}>
              {storeData.recommended.map((store) => (
                <StoreButton
                  key={store.id}
                  store={store}
                  isSelected={selectedStores.includes(store.id)}
                  onToggle={() => toggleStore(store.id)}
                />
              ))}
            </View>
          </>
        )}

        {/* Mainstream UK Supermarkets */}
        {storeData.mainstream.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>UK supermarkets</Text>
            <View style={styles.storeGrid}>
              {storeData.mainstream.map((store) => (
                <StoreButton
                  key={store.id}
                  store={store}
                  isSelected={selectedStores.includes(store.id)}
                  onToggle={() => toggleStore(store.id)}
                />
              ))}
            </View>
          </>
        )}

        {/* H8 fix: Empty state when no stores available */}
        {storeData.recommended.length === 0 && storeData.mainstream.length === 0 && (
          <View style={styles.emptyContainer}>
            <MaterialCommunityIcons name="store-off" size={48} color={colors.text.tertiary} />
            <Text style={styles.emptyText}>No stores available for your area yet.</Text>
            <Text style={styles.emptySubtext}>You can skip this step and add stores later.</Text>
          </View>
        )}
      </ScrollView>

      {/* Pinned Buttons */}
      <View style={[styles.pinnedButtonContainer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <GlassButton
          variant="primary"
          size="lg"
          icon="arrow-right"
          onPress={handleContinue}
          loading={isSaving}
          disabled={selectedStores.length === 0 || isSaving}
        >
          {selectedStores.length === 0
            ? "Select at least one store"
            : `Continue (${selectedStores.length} selected)`}
        </GlassButton>

        <GlassButton
          variant="ghost"
          size="md"
          onPress={handleSkip}
          disabled={isSaving}
        >
          Skip for now
        </GlassButton>
      </View>
    </GlassScreen>
  );
}

// =============================================================================
// STORE BUTTON COMPONENT
// =============================================================================

interface StoreInfo {
  id: string;
  displayName: string;
  color: string;
  type: string;
  marketShare: number;
}

interface StoreButtonProps {
  store: StoreInfo;
  isSelected: boolean;
  onToggle: () => void;
}

function StoreButton({ store, isSelected, onToggle }: StoreButtonProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = () => {
    scale.value = withSpring(0.95, animations.spring.stiff);
  };

  const handlePressOut = () => {
    scale.value = withSpring(1, animations.spring.gentle);
  };

  // Determine accent color based on selection
  const accentColor = isSelected ? store.color : undefined;

  return (
    <Animated.View style={[styles.storeButtonWrapper, animatedStyle]}>
      <Pressable
        onPress={onToggle}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
      >
        <GlassCard
          variant={isSelected ? "bordered" : "standard"}
          accentColor={accentColor}
          style={[styles.storeButton, isSelected && styles.storeButtonSelected]}
        >
          {/* Brand Color Chip */}
          <View style={[styles.colorChip, { backgroundColor: store.color }]} />

          {/* Store Name */}
          <Text
            style={[
              styles.storeName,
              isSelected && { color: store.color },
            ]}
            numberOfLines={1}
          >
            {store.displayName}
          </Text>

          {/* Store Type Badge */}
          <Text style={styles.storeType}>{store.type}</Text>

          {/* Checkmark */}
          {isSelected && (
            <View style={[styles.checkmark, { backgroundColor: store.color }]}>
              <MaterialCommunityIcons
                name="check"
                size={14}
                color={colors.text.primary}
              />
            </View>
          )}
        </GlassCard>
      </Pressable>
    </Animated.View>
  );
}

// =============================================================================
// STYLES
// =============================================================================

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.xl,
  },
  loadingIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: `${colors.accent.primary}20`,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: spacing.lg,
  },
  spinner: {
    marginTop: spacing.md,
  },
  loadingText: {
    ...typography.bodyLarge,
    color: colors.text.secondary,
    marginTop: spacing.md,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.lg,
  },
  title: {
    ...typography.displaySmall,
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  sectionHeader: {
    marginBottom: spacing.lg,
  },
  description: {
    ...typography.bodyMedium,
    color: colors.text.secondary,
    lineHeight: 22,
  },
  sectionTitle: {
    ...typography.headlineSmall,
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  storeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  storeButtonWrapper: {
    width: "48%",
    flexGrow: 1,
  },
  storeButton: {
    alignItems: "center",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    position: "relative",
    minHeight: 100,
    justifyContent: "center",
  },
  storeButtonSelected: {
    backgroundColor: `${colors.glass.backgroundStrong}`,
  },
  colorChip: {
    width: 40,
    height: 8,
    borderRadius: 4,
    marginBottom: spacing.sm,
  },
  storeName: {
    ...typography.bodyMedium,
    color: colors.text.primary,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 4,
  },
  storeType: {
    ...typography.labelSmall,
    color: colors.text.tertiary,
    textTransform: "capitalize",
  },
  checkmark: {
    position: "absolute",
    top: spacing.sm,
    right: spacing.sm,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyContainer: {
    alignItems: "center",
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  emptyText: {
    ...typography.bodyLarge,
    color: colors.text.secondary,
    textAlign: "center",
  },
  emptySubtext: {
    ...typography.bodySmall,
    color: colors.text.tertiary,
    textAlign: "center",
  },
  pinnedButtonContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
    backgroundColor: "rgba(13, 21, 40, 0.95)",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.08)",
  },
});
