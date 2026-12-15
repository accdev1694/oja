/**
 * Opens a pantry item's editor when the app arrives from a scan with `?editItem=<id>`:
 * name, size, quantity and price loaded, ready to finish and save.
 */
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery } from "convex/react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { GlassButton, GlassModal, colors, useGlassAlert } from "@/components/ui/glass";
import { styles } from "@/components/list/modals/EditItemModal.styles";

export function EditScannedPantryItem() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const { alert } = useGlassAlert();
  const requested = typeof params.editItem === "string" ? (params.editItem as Id<"pantryItems">) : undefined;
  const [openId, setOpenId] = useState<Id<"pantryItems"> | null>(null);
  const item = useQuery(api.pantryItems.getById, openId ? { id: openId } : "skip");
  const update = useMutation(api.pantryItems.update);
  const [name, setName] = useState("");
  const [size, setSize] = useState("");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");

  // Take the request once, then clear it from the route so it cannot reopen
  useEffect(() => {
    if (!requested) return;
    setOpenId(requested);
    router.setParams({ editItem: undefined });
  }, [requested, router]);

  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setSize(item.defaultSize ?? "");
    setQuantity(item.quantity ? String(item.quantity) : "1");
    setPrice(item.lastPrice != null ? String(item.lastPrice) : "");
  }, [item]);

  const close = () => setOpenId(null);

  const save = async () => {
    if (!item || !name.trim()) return;
    const qty = parseInt(quantity, 10);
    const cost = parseFloat(price);
    try {
      await update({
        id: item._id,
        name: name.trim(),
        size: size.trim(),
        ...(qty > 0 ? { quantity: qty } : {}),
        ...(!isNaN(cost) && cost >= 0 && cost !== item.lastPrice ? { lastPrice: cost } : {}),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
    } catch (error) {
      console.error("Failed to update pantry item:", error);
      alert("Error", "Failed to update item");
    }
  };

  const field = (label: string, value: string, onChange: (v: string) => void, extra: { placeholder: string; keyboardType?: "number-pad" | "decimal-pad"; autoFocus?: boolean }) => (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{label}</Text>
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.textInput}
          value={value}
          onChangeText={onChange}
          placeholderTextColor={colors.text.tertiary}
          accessibilityLabel={label}
          {...extra}
        />
      </View>
    </View>
  );

  return (
    <GlassModal visible={openId !== null && !!item} onClose={close} maxWidth={360} avoidKeyboard>
      <View style={styles.header} accessible accessibilityRole="header" accessibilityLabel={`Edit pantry item: ${item?.name ?? "item"}`}>
        <MaterialCommunityIcons name="pencil" size={28} color={colors.accent.primary} />
        <Text style={styles.title}>Edit Item</Text>
      </View>
      {field("Name", name, setName, { placeholder: "Item name", autoFocus: true })}
      {field("Size", size, setSize, { placeholder: "e.g., 500ml, 2pt, 250g" })}
      <View style={styles.inputRow}>
        <View style={{ flex: 1 }}>{field("Quantity", quantity, setQuantity, { placeholder: "1", keyboardType: "number-pad" })}</View>
        <View style={{ flex: 1 }}>{field("Price (£)", price, setPrice, { placeholder: "0.00", keyboardType: "decimal-pad" })}</View>
      </View>
      <View style={styles.actions} accessibilityRole="toolbar">
        <GlassButton variant="ghost" size="md" onPress={close} style={{ flex: 1 }} accessibilityLabel="Cancel editing">Cancel</GlassButton>
        <GlassButton variant="primary" size="md" icon="check" onPress={save} style={{ flex: 1 }} disabled={!name.trim()} accessibilityLabel="Save changes">Save</GlassButton>
      </View>
    </GlassModal>
  );
}
