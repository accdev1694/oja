/**
 * ListActionRow - Store dropdown and Add Items button for list header.
 */

import { memo, useCallback, useState, useMemo, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  colors,
  borderRadius,
  GuidedBorder,
} from "@/components/ui/glass";
import { haptic } from "@/lib/haptics/safeHaptics";
import { styles } from "./listActionRow.styles";
import { WhisperBubble } from "@/components/ui/hints/WhisperBubble";
import { getAllStores, getStoreInfoSafe } from "@/convex/lib/storeNormalizer";
import type { StoreInfo } from "@/convex/lib/storeNormalizer";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface ListActionRowProps {
  storeName?: string;
  storeColor?: string;
  hasStore: boolean;
  currentStoreId?: string;
  userFavorites: string[];
  itemCount: number;
  onStoreSelect: (storeId: string) => void;
  onAddItemsPress: () => void;
  onDropdownOpenChange?: (open: boolean) => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export const ListActionRow = memo(function ListActionRow({
  storeName,
  storeColor,
  hasStore,
  currentStoreId,
  userFavorites,
  itemCount,
  onStoreSelect,
  onAddItemsPress,
  onDropdownOpenChange,
}: ListActionRowProps) {
  // ── Store dropdown state ──────────────────────────────────────────────────
  const [showStoreDropdown, setShowStoreDropdown] = useState(false);

  useEffect(() => {
    onDropdownOpenChange?.(showStoreDropdown);
  }, [showStoreDropdown, onDropdownOpenChange]);

  const { favStores, otherStores } = useMemo(() => {
    const allStores = getAllStores();
    const favSet = new Set(userFavorites);

    const favs: StoreInfo[] = [];
    for (const favId of userFavorites) {
      const info = getStoreInfoSafe(favId);
      if (info) favs.push(info);
    }

    const others = allStores.filter((s) => !favSet.has(s.id));
    return { favStores: favs, otherStores: others };
  }, [userFavorites]);

  const handleStorePress = useCallback(() => {
    haptic("light");
    setShowStoreDropdown((prev) => !prev);
  }, []);

  const handleStoreSelect = useCallback(
    (storeId: string) => {
      haptic("light");
      onStoreSelect(storeId);
      setShowStoreDropdown(false);
    },
    [onStoreSelect],
  );

  const handleAddItemsPress = useCallback(() => {
    if (!hasStore) return;
    haptic("light");
    onAddItemsPress();
  }, [hasStore, onAddItemsPress]);

  return (
    <View style={styles.wrapper}>
      <View style={styles.row}>
        {/* Store Selector + floating whisper */}
        <View style={styles.btnColumn}>
          <WhisperBubble
            hintId="list/pick-store"
            text="Pick a store"
            visible={!hasStore}
            placement="above"
          />
          <GuidedBorder
            active={!hasStore}
            borderRadius={borderRadius.md}
          >
            <Pressable
              style={({ pressed }) => [
                styles.button,
                pressed && styles.buttonPressed,
                showStoreDropdown && styles.buttonActive,
              ]}
              onPress={handleStorePress}
              accessibilityLabel={hasStore ? `Store: ${storeName}` : "Select store"}
              accessibilityRole="button"
            >
              <MaterialCommunityIcons
                name={hasStore ? "swap-horizontal" : "store-outline"}
                size={16}
                color={hasStore ? colors.accent.primary : colors.text.secondary}
              />
              <Text
                style={[styles.buttonText, hasStore && styles.storeNameText]}
                numberOfLines={1}
              >
                {hasStore ? "Switch Store" : "Store"}
              </Text>
              <MaterialCommunityIcons
                name={showStoreDropdown ? "chevron-up" : "chevron-down"}
                size={16}
                color={colors.text.tertiary}
              />
            </Pressable>
          </GuidedBorder>
        </View>

        {/* Add Items Button + floating whispers */}
        <View style={styles.btnColumn}>
          <WhisperBubble
            hintId="list/add-items"
            text="Add items to list"
            visible={hasStore && itemCount === 0}
            placement="above"
          />
          <WhisperBubble
            hintId="list/keep-adding"
            text="Add more or go shopping"
            visible={hasStore && itemCount > 0}
            placement="above"
          />
          <GuidedBorder
            active={hasStore}
            borderRadius={borderRadius.md}
          >
            <Pressable
              style={({ pressed }) => [
                styles.button,
                hasStore ? styles.buttonActive : styles.buttonDisabled,
                hasStore && pressed && styles.buttonActivePressed,
              ]}
              onPress={handleAddItemsPress}
              disabled={!hasStore}
              accessibilityLabel="Add items"
              accessibilityRole="button"
              accessibilityState={{ disabled: !hasStore }}
            >
              {hasStore ? (
                <MaterialCommunityIcons
                  name="plus"
                  size={18}
                  color={colors.accent.primary}
                />
              ) : null}
              <Text
                style={[
                  styles.buttonText,
                  hasStore ? styles.addItemsTextActive : styles.addItemsTextDisabled,
                ]}
                numberOfLines={1}
              >
                Add Items
              </Text>
            </Pressable>
          </GuidedBorder>
        </View>
      </View>

      {!hasStore && !showStoreDropdown && (
        <Text style={styles.disabledReason}>Pick a store first to add items</Text>
      )}

      {/* Inline Store Dropdown — at wrapper level so it spans full width */}
      {showStoreDropdown && (
        <>
          <Pressable
            style={styles.backdrop}
            onPress={() => setShowStoreDropdown(false)}
          />
          <View style={styles.dropdown}>
            <ScrollView
              style={styles.dropdownScroll}
              contentContainerStyle={styles.dropdownScrollContent}
              showsVerticalScrollIndicator={false}
              bounces={false}
              nestedScrollEnabled
            >
              {favStores.length > 0 && (
                <>
                  <Text style={styles.dropdownSectionHeader}>YOUR STORES</Text>
                  {favStores.map((store) => (
                    <Pressable
                      key={store.id}
                      style={[
                        styles.storeRow,
                        store.id === currentStoreId && styles.storeRowSelected,
                      ]}
                      onPress={() => handleStoreSelect(store.id)}
                    >
                      <View style={[styles.storeDot, { backgroundColor: store.color }]} />
                      <Text
                        style={[
                          styles.storeRowText,
                          store.id === currentStoreId && styles.storeRowTextSelected,
                        ]}
                        numberOfLines={1}
                      >
                        {store.displayName}
                      </Text>
                      {store.id === currentStoreId && (
                        <MaterialCommunityIcons
                          name="check"
                          size={18}
                          color={colors.accent.primary}
                        />
                      )}
                    </Pressable>
                  ))}
                </>
              )}

              {otherStores.length > 0 && (
                <>
                  {favStores.length > 0 && <View style={styles.dropdownDivider} />}
                  <Text style={styles.dropdownSectionHeader}>ALL STORES</Text>
                  {otherStores.map((store) => (
                    <Pressable
                      key={store.id}
                      style={[
                        styles.storeRow,
                        store.id === currentStoreId && styles.storeRowSelected,
                      ]}
                      onPress={() => handleStoreSelect(store.id)}
                    >
                      <View style={[styles.storeDot, { backgroundColor: store.color }]} />
                      <Text
                        style={[
                          styles.storeRowText,
                          store.id === currentStoreId && styles.storeRowTextSelected,
                        ]}
                        numberOfLines={1}
                      >
                        {store.displayName}
                      </Text>
                      {store.id === currentStoreId && (
                        <MaterialCommunityIcons
                          name="check"
                          size={18}
                          color={colors.accent.primary}
                        />
                      )}
                    </Pressable>
                  ))}
                </>
              )}
            </ScrollView>
          </View>
        </>
      )}
    </View>
  );
});
