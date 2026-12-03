import React from "react";
import { View, Text, Pressable } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { styles } from "./styles";

/** Header icon button with a short visible label and a spoken label. */
export function HeaderAction({
  label,
  hint,
  icon,
  color,
  onPress,
  active,
  badge,
  disabled,
}: {
  label: string;
  hint: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  color: string;
  onPress: () => void;
  active?: boolean;
  badge?: number;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.headerAction, disabled && { opacity: 0.4 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      accessibilityRole="button"
      accessibilityLabel={hint}
      hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
    >
      <View style={[styles.iconButtonSmall, active && styles.iconButtonActive]}>
        <MaterialCommunityIcons name={icon} size={16} color={color} />
        {(badge ?? 0) > 0 && (
          <View style={styles.chatBadge}>
            <Text style={styles.chatBadgeText}>{(badge ?? 0) > 9 ? "9+" : badge}</Text>
          </View>
        )}
      </View>
      <Text style={styles.headerActionLabel}>{label}</Text>
    </Pressable>
  );
}
