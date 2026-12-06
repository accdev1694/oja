import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { View, Text, TextInput } from "react-native";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { GlassModal, GlassButton, useGlassAlert } from "@/components/ui/glass";
import { haptic } from "@/lib/haptics/safeHaptics";
import { useProductScanner } from "@/hooks/useProductScanner";
import { useItemSuggestions } from "@/hooks/useItemSuggestions";
import type { ItemSuggestion } from "@/hooks/useItemSuggestions";
import type { VariantOption } from "@/components/items/VariantPicker";
import { useVariantPrefetch } from "@/hooks/useVariantPrefetch";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardVisibility } from "@/hooks/useKeyboardVisibility";
import { usePantryCategorization } from "@/hooks/usePantryCategorization";
import type { PantryFilter } from "@/hooks/usePantryCategorization";
import { usePantrySelection } from "@/hooks/usePantrySelection";
import { mapVariantSizes } from "@/lib/variantMapper";
import { useCapsulePulse } from "@/hooks/useCapsulePulse";
import { useRefineListItemPrice } from "@/hooks/useRefineListItemPrice";
import { useSuggestionPrefill } from "@/hooks/useSuggestionPrefill";
import { priceOrigin } from "@/lib/list/priceOrigin";
import type { ListPriceSource } from "@/convex/lib/priceSource";

import { styles } from "./add-items/styles";
import { AddItemsHeader } from "./add-items/AddItemsHeader";
import { UnifiedInputBar } from "./add-items/UnifiedInputBar";
import { FeedbackPills } from "./add-items/FeedbackPills";
import { PantryView } from "./add-items/PantryView";
import { SearchView } from "./add-items/SearchView";

export interface AddItemsModalProps {
  visible: boolean;
  onClose: () => void;
  listId: Id<"shoppingLists">;
  listStoreName?: string;
  listNormalizedStoreId?: string;
  existingItems?: { name: string; size?: string }[];
}

interface SelectedItem {
  name: string;
  category?: string;
  size?: string;
  unit?: string;
  estimatedPrice?: number;
  priceSource?: ListPriceSource;
  quantity: number;
  source: "search" | "pantry" | "manual";
  pantryItemId?: Id<"pantryItems">;
  storeId?: string;
  storeName?: string;
}

interface AddedFeedbackItem {
  id: number;
  name: string;
  size?: string;
  price?: number;
}

type ActiveView = "search" | "pantry";

export function AddItemsModal({
  visible, onClose, listId, listStoreName, listNormalizedStoreId, existingItems,
}: AddItemsModalProps) {
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisibility();
  const { triggerPrefetch } = useVariantPrefetch({
    store: listNormalizedStoreId ?? listStoreName ?? "tesco",
  });

  const productScanner = useProductScanner({
    onDuplicate: (existing) => {
      alert("Already Scanned", `${existing.name} is already in this session.`);
    },
  });

  useEffect(() => {
    if (visible) { productScanner.clearAll(); }
  }, [visible, productScanner.clearAll]);

  const [itemName, setItemName] = useState("");
  const [manualQty, setManualQty] = useState("1");
  const [editingField, setEditingField] = useState<"size" | "qty" | "price" | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>("search");
  const [filterChoice, setFilterChoice] = useState<PantryFilter | null>(null);
  const [selectedVariantName, setSelectedVariantName] = useState<string | undefined>(undefined);
  const [scannedCategory, setScannedCategory] = useState<string | undefined>(undefined);
  const [addedThisSession, setAddedThisSession] = useState<AddedFeedbackItem[]>([]);
  const [sessionAddCount, setSessionAddCount] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const feedbackIdRef = useRef(0);
  const pendingAddsRef = useRef(new Set<string>());

  const capsulePulseStyle = useCapsulePulse(activeView === "pantry");

  const handlePantryFilterSwitch = useCallback((index: number) => {
    setFilterChoice(index === 0 ? "low" : "all");
  }, []);

  const { alert } = useGlassAlert();
  const itemInputRef = useRef<TextInput>(null);
  const sizeInputRef = useRef<TextInput>(null);
  const qtyInputRef = useRef<TextInput>(null);
  const priceInputRef = useRef<TextInput>(null);

  const {
    suggestions, isLoading: isSuggestionsLoading, resultTerm,
    search: searchItems, clear: clearSuggestions,
  } = useItemSuggestions({ storeName: listStoreName });
  const {
    selectedSuggestion, manualSize, manualPrice, priceTyped, isStale,
    setManualSize, setManualPrice, selectSuggestion, clearSuggested, resetPrefill,
  } = useSuggestionPrefill({ itemName, suggestions, resultTerm, enabled: activeView === "search" });
  const refinePrice = useRefineListItemPrice();

  const enrichVariant = useMutation(api.itemVariants.enrichFromScan);
  const priceEstimate = useQuery(
    api.currentPrices.getEstimate,
    itemName.trim().length >= 2 ? { itemName: itemName.trim() } : "skip"
  );

  const variantArgs = useMemo(() => {
    if (!selectedSuggestion || !listNormalizedStoreId) return "skip" as const;
    return {
      itemName: selectedSuggestion.name, store: listNormalizedStoreId,
      ...(selectedSuggestion.category ? { category: selectedSuggestion.category } : {}),
    };
  }, [selectedSuggestion, listNormalizedStoreId]);

  const variantResult = useQuery(api.itemVariants.getSizesForStore, variantArgs);
  const isVariantsLoading = variantArgs !== "skip" && variantResult === undefined;
  const variantOptions: VariantOption[] = useMemo(
    () => mapVariantSizes(variantResult?.sizes), [variantResult]
  );

  const createItem = useMutation(api.listItems.create);
  const addAndSeedPantry = useMutation(api.listItems.addAndSeedPantry);
  const updateItem = useMutation(api.listItems.update);

  const {
    outOfStock, runningLow, fullyStocked,
    isPantryLoading, pantryNeedCount, totalPantryCount,
    lowAddableCount, allAddableCount, isItemOnList, getPantryListData,
  } = usePantryCategorization(existingItems);

  // Starter pantries are fully stocked, so "low" would open on an empty tab
  const pantryFilter: PantryFilter = filterChoice ?? (pantryNeedCount > 0 ? "low" : "all");
  const pantryListData = useMemo(
    () => getPantryListData(pantryFilter), [getPantryListData, pantryFilter]
  );

  const altSuggestions = useMemo(() => {
    if (!selectedSuggestion || suggestions.length <= 1) return [];
    return suggestions.filter((s: ItemSuggestion) => s.name !== selectedSuggestion.name).slice(0, 5);
  }, [suggestions, selectedSuggestion]);

  const resetInputFields = useCallback(() => {
    setItemName(""); setManualQty("1"); resetPrefill();
    setEditingField(null);
    setSelectedVariantName(undefined); setScannedCategory(undefined);
    setActiveView("search"); clearSuggestions();
    setTimeout(() => itemInputRef.current?.focus(), 150);
  }, [clearSuggestions, resetPrefill]);

  const showAddedFeedback = useCallback(
    (name: string, size?: string, _unit?: string, price?: number, alsoInPantry?: boolean) => {
      const id = ++feedbackIdRef.current;
      setAddedThisSession((prev) => [{ id, name, size, price, alsoInPantry }, ...prev]);
      setSessionAddCount((prev) => prev + 1);
      setTimeout(() => { setAddedThisSession((prev) => prev.filter((f) => f.id !== id)); }, 2500);
    }, []
  );

  const addItemToList = useCallback(
    async (item: SelectedItem, force = false) => {
      const dedupKey = `${item.name.toLowerCase()}::${(item.size || "").toLowerCase()}`;
      if (!force && pendingAddsRef.current.has(dedupKey)) return;
      pendingAddsRef.current.add(dedupKey);
      setIsAdding(true);
      try {
        const seedsPantry = !item.category && !item.pantryItemId; const result = seedsPantry
          ? await addAndSeedPantry({ listId, name: item.name, category: "Uncategorized", size: item.size, unit: item.unit, estimatedPrice: item.estimatedPrice, priceSource: item.priceSource, quantity: item.quantity, force })
          : await createItem({ listId, name: item.name, quantity: item.quantity, category: item.category, size: item.size, unit: item.unit, estimatedPrice: item.estimatedPrice, priceSource: item.priceSource, ...(item.pantryItemId ? { pantryItemId: item.pantryItemId } : {}), force });
        if (result && typeof result === "object" && "status" in result && result.status === "duplicate") {
          const r = result as Record<string, unknown>;
          const existingItemId = r.existingItemId as Id<"listItems"> | undefined;
          const existingName = (r.existingName as string | undefined) ?? item.name;
          const existingQty = (r.existingQuantity as number | undefined) ?? 1;
          const existingSize = r.existingSize as string | undefined;
          const isChecked = r.isChecked as boolean | undefined;
          const sizeLabel = existingSize ? ` (${existingSize})` : "";
          const locationMsg = isChecked ? "in your Checked section" : "on your list";
          const newQty = existingQty + item.quantity;
          alert("Already on List",
            `"${existingName}"${sizeLabel} (\u00D7${existingQty}) is already ${locationMsg}. What would you like to do?`,
            [
              { text: "Cancel", style: "cancel" },
              { text: `Increment to \u00D7${newQty}`, onPress: async () => {
                if (existingItemId) {
                  try { await updateItem({ id: existingItemId, quantity: newQty }); haptic("success"); showAddedFeedback(existingName, existingSize, item.unit, item.estimatedPrice); }
                  catch (err) { console.error("Failed to increment:", err); alert("Error", "Failed to update quantity"); }
                }
              }},
              { text: "Add Separate", onPress: () => { addItemToList(item, true); } },
            ]
          );
          return;
        }
        refinePrice(result);
        haptic("success");
        showAddedFeedback(item.name, item.size, item.unit, item.estimatedPrice, seedsPantry);
      } catch (error) { console.error("Failed to add item:", error); haptic("error"); }
      finally { pendingAddsRef.current.delete(dedupKey); setIsAdding(false); }
    },
    [listId, createItem, addAndSeedPantry, updateItem, alert, showAddedFeedback, refinePrice]
  );

  const {
    selectedPantryIds, bulkAddingFilter,
    togglePantrySelection, toggleSelectAllPantry,
    handleAddSelected, clearSelection,
  } = usePantrySelection({
    outOfStock, runningLow, fullyStocked,
    lowAddableCount, allAddableCount,
    isItemOnList, addItemToList, setIsAdding,
  });

  const handleNameChange = useCallback((text: string) => {
    setItemName(text); setSelectedVariantName(undefined);
    if (scannedCategory) setScannedCategory(undefined);
    if (activeView !== "search") setActiveView("search");
    clearSuggested(); searchItems(text); triggerPrefetch(text);
  }, [activeView, scannedCategory, searchItems, triggerPrefetch, clearSuggested]);

  const handleSelectSuggestion = useCallback((suggestion: ItemSuggestion) => {
    haptic("light"); selectSuggestion(suggestion); setSelectedVariantName(undefined);
    setItemName(suggestion.name);
  }, [selectSuggestion]);

  const handleVariantSelect = useCallback((variantName: string) => {
    haptic("medium");
    const variant = variantOptions.find((v) => v.variantName === variantName);
    const name = selectedSuggestion?.name || itemName.trim();
    if (!name) return;
    resetInputFields();
    const price = variant?.price ?? (manualPrice ? parseFloat(manualPrice) : undefined);
    addItemToList({
      name, quantity: parseInt(manualQty, 10) || 1,
      size: variant?.size || manualSize || undefined, unit: variant?.unit || undefined,
      estimatedPrice: price,
      category: selectedSuggestion?.category || scannedCategory, source: "manual",
      priceSource: priceOrigin(price, { typed: variant?.price == null && priceTyped, variant, suggestion: selectedSuggestion }),
      pantryItemId: selectedSuggestion?.pantryItemId ? (selectedSuggestion.pantryItemId as Id<"pantryItems">) : undefined,
    });
  }, [variantOptions, selectedSuggestion, itemName, manualQty, manualSize, manualPrice, priceTyped, scannedCategory, addItemToList, resetInputFields]);

  const handleAddManualItem = useCallback(async () => {
    const trimmed = itemName.trim();
    if (!trimmed) return;
    haptic("light");
    const qty = parseInt(manualQty, 10) || 1;
    const price = manualPrice ? parseFloat(manualPrice) : (priceEstimate?.cheapest?.price ?? undefined);
    const selectedVariant = variantOptions.find((v) => v.variantName === selectedVariantName);
    await addItemToList({
      name: trimmed, quantity: qty, size: manualSize || undefined, unit: selectedVariant?.unit || undefined,
      estimatedPrice: price, category: selectedSuggestion?.category || scannedCategory, source: "manual",
      priceSource: priceOrigin(price, { typed: priceTyped, suggestion: selectedSuggestion, estimate: priceEstimate?.cheapest }),
      pantryItemId: selectedSuggestion?.pantryItemId ? (selectedSuggestion.pantryItemId as Id<"pantryItems">) : undefined,
    });
    resetInputFields();
  }, [itemName, manualSize, manualQty, manualPrice, priceTyped, priceEstimate, selectedSuggestion, selectedVariantName, scannedCategory, variantOptions, addItemToList, resetInputFields]);

  const handleCameraScan = useCallback(async () => {
    haptic("medium");
    try {
      const product = await productScanner.captureProduct();
      if (product) {
        await addItemToList({
          name: product.name, quantity: 1, size: product.size || undefined, unit: product.unit || undefined,
          estimatedPrice: product.estimatedPrice != null && isFinite(product.estimatedPrice) ? product.estimatedPrice : undefined,
          category: product.category, source: "manual", priceSource: product.priceSource,
        });
        resetInputFields();
        if (product.size && product.category) {
          const baseItem = selectedSuggestion?.name ?? (product.name.replace(/^\d+\s*(pk|pack|g|kg|ml|l|pt|pint)s?\s*/i, "").replace(/\s+\d+\s*(pk|pack|g|kg|ml|l|pt|pint)s?\s*$/i, "").trim() || product.name);
          const label = product.brand ? `${product.brand} ${product.size}` : product.size;
          enrichVariant({ baseItem, size: product.size, unit: product.unit ?? "", category: product.category, brand: product.brand, productName: product.name, displayLabel: label, estimatedPrice: product.estimatedPrice, confidence: product.confidence, imageStorageId: product.imageStorageId as Id<"_storage"> }).catch(() => {});
        }
      }
    } catch (error) { console.error("Camera scan failed:", error); haptic("error"); }
  }, [productScanner, enrichVariant, selectedSuggestion, addItemToList, resetInputFields]);

  const handleFieldToggle = useCallback((field: "size" | "qty" | "price") => {
    haptic("light");
    setEditingField((prev) => (prev === field ? null : field));
    setTimeout(() => {
      if (field === "size") sizeInputRef.current?.focus();
      else if (field === "qty") qtyInputRef.current?.focus();
      else if (field === "price") priceInputRef.current?.focus();
    }, 100);
  }, []);

  const handleClose = useCallback(() => {
    setItemName(""); setManualQty("1"); resetPrefill();
    setEditingField(null); setAddedThisSession([]); setSessionAddCount(0);
    setSelectedVariantName(undefined); setScannedCategory(undefined);
    setActiveView("search"); setFilterChoice(null); clearSelection();
    clearSuggestions(); productScanner.clearAll(); pendingAddsRef.current.clear();
    onClose();
  }, [onClose, clearSuggestions, productScanner, clearSelection, resetPrefill]);

  return (
    <GlassModal
      visible={visible} onClose={handleClose} animationType="slide" position="bottom"
      maxWidth="full" avoidKeyboard statusBarTranslucent fillHeight overlayOpacity={0.7}
      contentStyle={[styles.modalContent, { marginBottom: keyboardVisible ? 0 : insets.bottom }]}
    >
      <AddItemsHeader onClose={handleClose} />
      <UnifiedInputBar
        activeView={activeView} itemName={itemName} onNameChange={handleNameChange}
        onShowPantry={() => { haptic("light"); setActiveView((prev) => (prev === "pantry" ? "search" : "pantry")); }}
        onCameraScan={handleCameraScan} isScanning={productScanner.isProcessing} itemInputRef={itemInputRef}
        manualSize={manualSize} manualQty={manualQty} manualPrice={manualPrice}
        editingField={editingField} onFieldToggle={handleFieldToggle}
        onManualSizeChange={setManualSize} onManualQtyChange={setManualQty} onManualPriceChange={setManualPrice}
        sizeInputRef={sizeInputRef} qtyInputRef={qtyInputRef} priceInputRef={priceInputRef}
        onFieldSubmit={() => setEditingField(null)} priceEstimate={priceEstimate} selectedSuggestion={selectedSuggestion}
      />
      <FeedbackPills addedThisSession={addedThisSession} />
      <View style={styles.contentArea}>
        {activeView === "pantry" ? (
          <PantryView
            isLoading={isPantryLoading} totalPantryCount={totalPantryCount}
            pantryNeedCount={pantryNeedCount} lowAddableCount={lowAddableCount}
            allAddableCount={allAddableCount} pantryFilter={pantryFilter}
            onFilterChange={handlePantryFilterSwitch} onSelectAll={toggleSelectAllPantry}
            bulkAddingFilter={bulkAddingFilter} capsulePulseStyle={capsulePulseStyle}
            pantryListData={pantryListData} isItemOnList={isItemOnList}
            selectedIds={selectedPantryIds} onToggleSelect={togglePantrySelection}
          />
        ) : (
          <SearchView
            itemName={itemName} isSuggestionsLoading={isSuggestionsLoading || isStale}
            selectedSuggestion={selectedSuggestion} onSelectSuggestion={handleSelectSuggestion}
            isVariantsLoading={isVariantsLoading} variantOptions={variantOptions}
            selectedVariantName={selectedVariantName} onVariantSelect={handleVariantSelect}
            altSuggestions={altSuggestions} listId={listId}
            onItemAddedFeedback={() => showAddedFeedback("Item", undefined, undefined, undefined)}
          />
        )}
      </View>
      <View style={styles.bottomBar}>
        {sessionAddCount > 0 && (
          <Text style={styles.subtotalText}>
            {sessionAddCount} item{sessionAddCount !== 1 ? "s" : ""} added
          </Text>
        )}
        {activeView === "pantry" && selectedPantryIds.size > 0 ? (
          <GlassButton variant="primary" size="lg" icon="playlist-plus" onPress={handleAddSelected} disabled={isAdding} loading={isAdding} style={styles.submitButton}>
            {`Add ${selectedPantryIds.size} Selected`}
          </GlassButton>
        ) : itemName.trim().length === 0 && !isAdding ? (
          <GlassButton variant="secondary" size="lg" icon="format-list-checks" onPress={handleClose} style={styles.submitButton}>
            Go to List
          </GlassButton>
        ) : (
          <GlassButton variant="primary" size="lg" onPress={handleAddManualItem} disabled={isAdding} loading={isAdding} style={styles.submitButton}>
            Add Item
          </GlassButton>
        )}
      </View>
    </GlassModal>
  );
}
