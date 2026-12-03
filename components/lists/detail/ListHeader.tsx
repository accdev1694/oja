import React, { useState, useRef, useEffect } from "react";
import { View, Text, Pressable, TextInput } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { colors } from "@/components/ui/glass";
import { HeaderAction } from "./HeaderAction";
import { styles } from "./styles";

interface ListHeaderProps {
  title: string;
  subtitle?: string;
  onBack: () => void;
  searchTerm: string;
  onSearchChange: (text: string) => void;
  onOpenSettings: () => void;
  onAddItem: () => void;
  canAddItems?: boolean;
  hasStore?: boolean;
  onShare: () => void;
  onHealthCheck?: () => void;
  hasItems?: boolean;
  isShared?: boolean;
  onOpenChat?: () => void;
  unreadChatCount?: number;
}

export const ListHeader = ({
  title,
  subtitle,
  onBack,
  searchTerm,
  onSearchChange,
  onOpenSettings,
  onAddItem,
  canAddItems = true,
  hasStore = true,
  onShare,
  onHealthCheck,
  hasItems,
  isShared,
  onOpenChat,
  unreadChatCount,
}: ListHeaderProps) => {
  const [searchVisible, setSearchVisible] = useState(false);
  const searchRef = useRef<TextInput>(null);

  useEffect(() => {
    if (searchVisible) {
      setTimeout(() => searchRef.current?.focus(), 100);
    } else if (searchTerm) {
      onSearchChange("");
    }
  }, [searchVisible]);

  return (
    <View style={styles.header}>
      {/* Row 1: Back + Title + Edit */}
      <View style={styles.headerTop}>
        <Pressable
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <MaterialCommunityIcons name="chevron-left" size={28} color={colors.text.primary} />
        </Pressable>

        <View style={styles.titleContainer}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        </View>

        <Pressable
          style={styles.iconButtonSmall}
          onPress={onOpenSettings}
          accessibilityRole="button"
          accessibilityLabel="Edit list name"
        >
          <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.text.secondary} />
        </Pressable>
      </View>

      {/* Row 2: Store name + Share + Search toggle */}
      <View style={styles.headerSecondRow}>
        <View style={styles.subtitleContainer}>
          {subtitle ? (
            <>
              <MaterialCommunityIcons name="store-outline" size={14} color={colors.text.tertiary} />
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            </>
          ) : (
            <Text style={styles.subtitlePlaceholder}>No store selected</Text>
          )}
        </View>
        <View style={styles.secondRowActions}>
          {canAddItems && (
            <HeaderAction label="Add" hint={hasStore ? "Add items" : "Pick a store first to add items"} icon="plus" color={colors.accent.primary} onPress={onAddItem} disabled={!hasStore} />
          )}
          <HeaderAction
            label={isShared ? "Team" : "Share"}
            hint={isShared ? "Shopping partners" : "Share list"}
            icon={isShared ? "account-group" : "share-variant-outline"}
            color={isShared ? colors.accent.primary : colors.text.secondary}
            onPress={onShare}
          />
          {hasItems && onHealthCheck && (
            <HeaderAction label="Health" hint="Health check" icon="heart-pulse" color={colors.semantic.success} onPress={onHealthCheck} />
          )}
          {isShared && onOpenChat && (
            <HeaderAction label="Chat" hint="List chat" icon="chat-outline" color={colors.accent.primary} onPress={onOpenChat} badge={unreadChatCount} />
          )}
          <HeaderAction
            label={searchVisible ? "Close" : "Search"}
            hint={searchVisible ? "Close search" : "Search items"}
            icon={searchVisible ? "close" : "magnify"}
            color={searchVisible ? colors.accent.primary : colors.text.secondary}
            active={searchVisible}
            onPress={() => setSearchVisible(!searchVisible)}
          />
        </View>
      </View>

      {/* Collapsible search bar */}
      {searchVisible && (
        <View style={styles.searchBar}>
          <MaterialCommunityIcons name="magnify" size={20} color={colors.text.tertiary} />
          <TextInput
            ref={searchRef}
            style={styles.searchInput}
            placeholder="Search items..."
            placeholderTextColor={colors.text.disabled}
            value={searchTerm}
            onChangeText={onSearchChange}
            clearButtonMode="while-editing"
          />
        </View>
      )}
    </View>
  );
};
