import { useState, useEffect } from "react";
import { View, Text, TextInput } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import {
  GlassButton,
  GlassModal,
  colors,
  useGlassAlert,
} from "@/components/ui/glass";
import type { Id } from "@/convex/_generated/dataModel";
import type { ListItem } from "@/components/list/ShoppingListItem";
import { GooglePriceCheck } from "@/components/pricing/GooglePriceCheck";
import { styles } from "./EditItemModal.styles";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface EditItemModalProps {
  /** The item being edited, or null if modal is closed */
  item: ListItem | null;
  /** The list's shop, named in the price search */
  storeName?: string;
  onClose: () => void;
  onSave: (updates: {
    id: Id<"listItems">;
    name?: string;
    quantity?: number;
    estimatedPrice?: number;
    size?: string;
    unit?: string;
    priceOverride?: boolean;
    sizeOverride?: boolean;
  }) => Promise<void>;
}

// ─── Component ──────────────────────────────────────────────────────────────

export function EditItemModal({ item, storeName, onClose, onSave }: EditItemModalProps) {
  const [editName, setEditName] = useState("");
  const [editQuantity, setEditQuantity] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editSize, setEditSize] = useState("");
  const [priceWasEdited, setPriceWasEdited] = useState(false);
  const [sizeWasEdited, setSizeWasEdited] = useState(false);
  const { alert } = useGlassAlert();

  // Sync fields when item changes
  useEffect(() => {
    if (item) {
      setEditName(item.name);
      setEditQuantity(String(item.quantity));
      setEditPrice(item.estimatedPrice ? String(item.estimatedPrice) : "");
      setEditSize(item.size || "");
      setPriceWasEdited(false);
      setSizeWasEdited(false);
    }
  }, [item]);

  // Track if user changed the price
  const handlePriceChange = (value: string) => {
    setEditPrice(value);
    const newPrice = parseFloat(value);
    if (!isNaN(newPrice) && newPrice !== item?.estimatedPrice) {
      setPriceWasEdited(true);
    }
  };

  // Track if user changed the size
  const handleSizeChange = (value: string) => {
    setEditSize(value);
    if (value !== item?.size) {
      setSizeWasEdited(true);
    }
  };

  function handleClose() {
    setEditName("");
    setEditQuantity("");
    setEditPrice("");
    setEditSize("");
    setPriceWasEdited(false);
    setSizeWasEdited(false);
    onClose();
  }

  async function handleSave() {
    if (!item) return;

    const updates: {
      id: Id<"listItems">;
      name?: string;
      quantity?: number;
      estimatedPrice?: number;
      size?: string;
      priceOverride?: boolean;
      sizeOverride?: boolean;
    } = { id: item._id };

    if (editName.trim() && editName !== item.name) {
      updates.name = editName.trim();
    }

    const qty = parseInt(editQuantity);
    if (!isNaN(qty) && qty > 0 && qty !== item.quantity) {
      updates.quantity = qty;
    }

    const price = parseFloat(editPrice);
    if (!isNaN(price) && price >= 0 && price !== item.estimatedPrice) {
      updates.estimatedPrice = price;
      updates.priceOverride = true;
    }

    // Handle size changes
    if (editSize !== item.size) {
      updates.size = editSize || undefined;
      if (editSize && editSize !== item.size) {
        updates.sizeOverride = true;
      }
    }

    try {
      await onSave(updates);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      handleClose();
    } catch (error) {
      console.error("Failed to update item:", error);
      alert("Error", "Failed to update item");
    }
  }

  // Check if this item has an original size (meaning it was changed from store switch)
  const hasOriginalSize = item?.originalSize && item.originalSize !== item.size;

  // Check if price was manually set
  const isPriceManual = item?.priceOverride || item?.priceSource === "manual";

  return (
    <GlassModal
      visible={item !== null}
      onClose={handleClose}
      maxWidth={360}
      avoidKeyboard
    >
      <View
        style={styles.header}
        accessible
        accessibilityRole="header"
        accessibilityLabel={`Edit item: ${item?.name || "item"}`}
      >
        <MaterialCommunityIcons name="pencil" size={28} color={colors.accent.primary} accessibilityElementsHidden />
        <Text style={styles.title}>Edit Item</Text>
      </View>

      <View style={styles.inputGroup}>
        <Text style={styles.inputLabel} nativeID="editNameLabel">Name</Text>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={editName}
            onChangeText={setEditName}
            placeholder="Item name"
            placeholderTextColor={colors.text.tertiary}
            autoFocus
            accessibilityLabel="Item name"
            accessibilityHint="Enter the name of this item"
            accessibilityLabelledBy="editNameLabel"
          />
        </View>
      </View>

      {/* Size input with "was X" indicator */}
      <View style={styles.inputGroup}>
        <View style={styles.labelRow}>
          <Text style={styles.inputLabel} nativeID="editSizeLabel">Size</Text>
          {hasOriginalSize && (
            <View
              style={styles.wasIndicator}
              accessible
              accessibilityLabel={`Size was changed from ${item?.originalSize}`}
            >
              <MaterialCommunityIcons
                name="arrow-left-right"
                size={12}
                color={colors.accent.warning}
                accessibilityElementsHidden
              />
              <Text style={styles.wasText}>was {item?.originalSize}</Text>
            </View>
          )}
        </View>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={editSize}
            onChangeText={handleSizeChange}
            placeholder="e.g., 500ml, 2pt, 250g"
            placeholderTextColor={colors.text.tertiary}
            accessibilityLabel={hasOriginalSize ? `Size, was ${item?.originalSize}` : "Size"}
            accessibilityHint="Enter the product size, for example 500ml, 2 pints, or 250 grams"
            accessibilityLabelledBy="editSizeLabel"
          />
        </View>
      </View>

      <View style={styles.inputRow}>
        <View style={[styles.inputGroup, { flex: 1 }]}>
          <Text style={styles.inputLabel} nativeID="editQuantityLabel">Quantity</Text>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.textInput}
              value={editQuantity}
              onChangeText={setEditQuantity}
              placeholder="1"
              placeholderTextColor={colors.text.tertiary}
              keyboardType="number-pad"
              accessibilityLabel="Quantity"
              accessibilityHint="Enter how many of this item you need"
              accessibilityLabelledBy="editQuantityLabel"
            />
          </View>
        </View>

        <View style={[styles.inputGroup, { flex: 1 }]}>
          <View style={styles.labelRow}>
            <Text style={styles.inputLabel} nativeID="editPriceLabel">Price ({"\u00A3"})</Text>
            {isPriceManual && (
              <View
                style={styles.manualBadge}
                accessible
                accessibilityLabel="Price was manually set"
              >
                <MaterialCommunityIcons
                  name="pencil"
                  size={10}
                  color={colors.accent.warm}
                  accessibilityElementsHidden
                />
                <Text style={styles.manualBadgeText}>Manual</Text>
              </View>
            )}
          </View>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.textInput}
              value={editPrice}
              onChangeText={handlePriceChange}
              placeholder="0.00"
              placeholderTextColor={colors.text.tertiary}
              keyboardType="decimal-pad"
              accessibilityLabel={isPriceManual ? "Price in pounds, manually set" : "Price in pounds"}
              accessibilityHint="Enter the price for this item. Changing this marks it as a manual override."
              accessibilityLabelledBy="editPriceLabel"
            />
          </View>
        </View>
      </View>

      {/* Info text for manual price */}
      {priceWasEdited && (
        <Text
          style={styles.infoText}
          accessible
          accessibilityRole="text"
          accessibilityLiveRegion="polite"
        >
          Editing the price will mark it as a manual override
        </Text>
      )}

      {item ? <GooglePriceCheck name={editName} size={editSize} storeName={storeName} /> : null}

      <View style={styles.actions} accessibilityRole="toolbar">
        <GlassButton
          variant="ghost"
          size="md"
          onPress={handleClose}
          style={{ flex: 1 }}
          accessibilityLabel="Cancel editing"
          accessibilityRole="button"
        >
          Cancel
        </GlassButton>
        <GlassButton
          variant="primary"
          size="md"
          icon="check"
          onPress={handleSave}
          style={{ flex: 1 }}
          disabled={!editName.trim()}
          accessibilityLabel={editName.trim() ? `Save changes to ${editName}` : "Enter a name to save"}
          accessibilityRole="button"
          accessibilityState={{ disabled: !editName.trim() }}
        >
          Save
        </GlassButton>
      </View>
    </GlassModal>
  );
}
