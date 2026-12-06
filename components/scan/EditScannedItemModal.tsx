import { useState, useEffect } from "react";
import { View, Text, TextInput, Pressable } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

import {
  GlassButton,
  GlassModal,
  colors,
} from "@/components/ui/glass";
import { AddSideButton } from "./AddSideButton";
import { styles } from "./EditScannedItemModal.styles";
import type { ScannedProduct } from "@/hooks/useProductScanner";
import { cleanItemForStorage } from "@/convex/lib/itemNameParser";
import type { ListPriceSource } from "@/convex/lib/priceSource";
import { editedPriceSource, scanPriceLabel } from "@/lib/list/scanPriceLabel";
import { GooglePriceCheck } from "@/components/pricing/GooglePriceCheck";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface EditedScannedItem {
  name: string;
  category: string;
  quantity: number;
  size?: string;
  unit?: string;
  brand?: string;
  estimatedPrice?: number;
  priceSource?: ListPriceSource;
  confidence: number;
  imageStorageId: string;
}

export interface EditScannedItemModalProps {
  product: ScannedProduct | null;
  onClose: () => void;
  onAddToList: (editedProduct: EditedScannedItem) => void;
  onAddToPantry: (editedProduct: EditedScannedItem) => void;
  /** Omit to hide the second-side button */
  onAddSide?: () => Promise<string | null>;
  isAddingSide?: boolean;
}

// ─── Component ──────────────────────────────────────────────────────────────

export function EditScannedItemModal({ product, onClose, onAddToList, onAddToPantry, onAddSide, isAddingSide = false }: EditScannedItemModalProps) {
  const [editName, setEditName] = useState("");
  const [editQuantity, setEditQuantity] = useState("1");
  const [editPrice, setEditPrice] = useState("");
  const [priceTyped, setPriceTyped] = useState(false);
  const [editSize, setEditSize] = useState("");
  const [editBrand, setEditBrand] = useState("");

  // Sync fields when product changes
  useEffect(() => {
    if (product) {
      setEditName(product.name);
      setEditQuantity(String(product.quantity || "1"));
      setEditPrice(product.estimatedPrice ? String(product.estimatedPrice.toFixed(2)) : "");
      setPriceTyped(false);
      setEditSize(product.size || "");
      setEditBrand(product.brand || "");
    }
  }, [product]);

  function handleClose() {
    setEditName("");
    setEditQuantity("1");
    setEditPrice("");
    setPriceTyped(false);
    setEditSize("");
    setEditBrand("");
    onClose();
  }

  const priceSource = product
    ? editedPriceSource(product, { name: editName, brand: editBrand, size: editSize, price: editPrice, typed: priceTyped })
    : undefined;
  const priceLabel = scanPriceLabel(priceSource);

  function buildEdited(): EditedScannedItem | null {
    if (!product || !editName.trim()) return null;

    const qty = parseInt(editQuantity);
    const price = parseFloat(editPrice);

    // Re-parse name/size/unit so edited size gets a valid unit
    const cleaned = cleanItemForStorage(
      editName.trim(),
      editSize.trim() || undefined,
      product.unit
    );

    return {
      name: cleaned.name,
      category: product.category,
      quantity: !isNaN(qty) && qty > 0 ? qty : 1,
      size: cleaned.size,
      unit: cleaned.unit,
      brand: editBrand.trim() || undefined,
      estimatedPrice: !isNaN(price) && price >= 0 ? price : undefined,
      priceSource,
      confidence: product.confidence,
      imageStorageId: product.imageStorageId,
    };
  }

  function handleAddToList() {
    const edited = buildEdited();
    if (!edited) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onAddToList(edited);
    handleClose();
  }

  function handleAddToPantry() {
    const edited = buildEdited();
    if (!edited) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onAddToPantry(edited);
    handleClose();
  }

  // Confidence indicator
  const confidenceColor =
    (product?.confidence ?? 0) >= 70
      ? colors.semantic.success
      : (product?.confidence ?? 0) >= 40
        ? colors.accent.warning
        : colors.semantic.danger;

  const confidenceLabel =
    (product?.confidence ?? 0) >= 70
      ? "Product read: high confidence"
      : (product?.confidence ?? 0) >= 40
        ? "Product read: medium confidence"
        : "Product read: low confidence";

  // Check if size is missing
  const isSizeMissing = !editSize.trim();

  return (
    <GlassModal
      visible={product !== null}
      onClose={handleClose}
      maxWidth={360}
      avoidKeyboard
    >
      <Pressable
        onPress={handleClose}
        style={styles.closeIcon}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Close"
      >
        <MaterialCommunityIcons name="close" size={20} color={colors.text.secondary} />
      </Pressable>

      <View style={styles.header}>
        <MaterialCommunityIcons name="package-variant-closed" size={28} color={colors.accent.primary} />
        <Text style={styles.title}>Review Scanned Item</Text>
        <Text style={styles.subtitle}>Confirm details before adding to list</Text>
      </View>

      {/* Confidence indicator */}
      <View style={styles.confidenceRow}>
        <MaterialCommunityIcons
          name={product?.confidence && product.confidence >= 70 ? "check-circle" : "alert-circle"}
          size={16}
          color={confidenceColor}
        />
        <Text style={[styles.confidenceText, { color: confidenceColor }]}>
          {confidenceLabel} ({product?.confidence ?? 0}%)
        </Text>
      </View>

      {onAddSide && product?.imageStorageId ? <AddSideButton key={product.imageStorageId} isReading={isAddingSide} onPress={onAddSide} /> : null}

      {/* Name input */}
      <View style={styles.inputGroup}>
        <Text style={styles.inputLabel}>Name</Text>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={editName}
            onChangeText={setEditName}
            placeholder="Product name"
            placeholderTextColor={colors.text.tertiary}
            autoFocus
          />
        </View>
      </View>

      {/* Brand input */}
      <View style={styles.inputGroup}>
        <Text style={styles.inputLabel}>Brand</Text>
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={editBrand}
            onChangeText={setEditBrand}
            placeholder="e.g., Heinz, Tesco, PG Tips"
            placeholderTextColor={colors.text.tertiary}
          />
        </View>
      </View>

      {/* Size input with warning if missing or estimated */}
      <View style={styles.inputGroup}>
        <View style={styles.labelRow}>
          <Text style={styles.inputLabel}>Size / Weight</Text>
          {isSizeMissing ? (
            <View style={styles.warningBadge}>
              <MaterialCommunityIcons name="alert" size={12} color={colors.accent.warning} />
              <Text style={styles.warningBadgeText}>Missing</Text>
            </View>
          ) : product?.sizeSource === "estimated" ? (
            <View style={[styles.warningBadge, { backgroundColor: "rgba(59, 130, 246, 0.15)" }]}>
              <MaterialCommunityIcons name="auto-fix" size={12} color={colors.accent.primary} />
              <Text style={[styles.warningBadgeText, { color: colors.accent.primary }]}>Estimated</Text>
            </View>
          ) : null}
        </View>
        <View style={[
          styles.inputContainer, 
          (isSizeMissing || product?.sizeSource === "estimated") && styles.inputContainerWarning
        ]}>
          <TextInput
            style={styles.textInput}
            value={editSize}
            onChangeText={setEditSize}
            placeholder="e.g., 500ml, 2pt, 400g"
            placeholderTextColor={colors.text.tertiary}
          />
        </View>
        {isSizeMissing ? (
          <Text style={styles.warningHint}>
            Adding size helps with duplicate detection
          </Text>
        ) : product?.sizeSource === "estimated" ? (
          <Text style={[styles.warningHint, { color: colors.text.secondary }]}>
            We estimated this standard size. Please check if it matches the pack.
          </Text>
        ) : null}
      </View>

      {/* Quantity and Price row */}
      <View style={styles.inputRow}>
        <View style={[styles.inputGroup, { flex: 1 }]}>
          <Text style={styles.inputLabel}>Quantity</Text>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.textInput}
              value={editQuantity}
              onChangeText={setEditQuantity}
              placeholder="1"
              placeholderTextColor={colors.text.tertiary}
              keyboardType="number-pad"
            />
          </View>
        </View>

        <View style={[styles.inputGroup, { flex: 1 }]}>
          <Text style={styles.inputLabel}>Price ({"\u00A3"})</Text>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.textInput}
              value={editPrice}
              onChangeText={(value) => { setEditPrice(value); setPriceTyped(true); }}
              placeholder="0.00"
              placeholderTextColor={colors.text.tertiary}
              keyboardType="decimal-pad"
            />
          </View>
          {priceLabel ? <Text style={[styles.warningHint, { color: colors.text.secondary }]}>{priceLabel}</Text> : null}
        </View>
      </View>

      {product ? <GooglePriceCheck name={editName} brand={editBrand} size={editSize} /> : null}

      {/* Actions */}
      <View style={styles.actions}>
        <GlassButton
          variant="ghost"
          size="md"
          onPress={handleAddToList}
          style={styles.actionButton}
          disabled={!editName.trim()}
        >
          Add to List
        </GlassButton>
        <GlassButton
          variant="primary"
          size="md"
          onPress={handleAddToPantry}
          style={styles.actionButton}
          disabled={!editName.trim()}
        >
          Add to Pantry
        </GlassButton>
      </View>
    </GlassModal>
  );
}
