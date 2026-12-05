import { useCallback, useState } from "react";
import { useAction, useMutation } from "convex/react";
import * as ImagePicker from "expo-image-picker";
import { api } from "@/convex/_generated/api";
import type { ScannedProduct } from "@/hooks/useProductScanner";
import { haptic } from "@/lib/haptics/safeHaptics";
import { mergeSides, toScannedProduct, uploadImage } from "./scanPipeline";

export type AddSideResult = { product: ScannedProduct } | { error: string } | null;

/** Photographs another side of a scanned product and reads both together. */
export function useAddSide(replaceByImage: (imageStorageId: string, product: ScannedProduct) => void) {
  const [isAddingSide, setIsAddingSide] = useState(false);
  const generateUploadUrl = useMutation(api.receipts.generateUploadUrl);
  const scanProduct = useAction(api.ai.scanProduct);

  /** null means the camera was closed without a photo. */
  const addSide = useCallback(
    async (product: ScannedProduct): Promise<AddSideResult> => {
      try {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== "granted") return { error: "Camera permission required" };
        const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, quality: 0.8 });
        if (shot.canceled || !shot.assets[0]) return null;

        setIsAddingSide(true);
        const otherSideStorageId = await uploadImage(shot.assets[0].uri, await generateUploadUrl());
        const parsed = await scanProduct({ storageId: product.imageStorageId, otherSideStorageId });
        if (!parsed.success) {
          haptic("error");
          return { error: parsed.rejection || "Could not read that side. Please try again." };
        }
        const merged = mergeSides(product, toScannedProduct(parsed, product.imageStorageId));
        replaceByImage(product.imageStorageId, merged);
        haptic("success");
        return { product: merged };
      } catch (error) {
        console.error("Second side scan error:", error);
        haptic("error");
        return { error: error instanceof Error ? error.message : "Failed to scan that side" };
      } finally {
        setIsAddingSide(false);
      }
    },
    [generateUploadUrl, scanProduct, replaceByImage],
  );

  return { addSide, isAddingSide };
}
