import { useState, useCallback } from "react";
import { useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { ScannedProduct } from "@/hooks/useProductScanner";

interface ImageProcessorProps {
  addPendingTile: (uri: string) => void;
  removePending: (uri: string) => void;
  promotePending: (uri: string, product: ScannedProduct) => void;
  checkDuplicate: (product: ScannedProduct) => boolean;
  setLastError: (msg: string | null) => void;
}
import { haptic } from "@/lib/haptics/safeHaptics";
import { toScannedProduct, uploadImage } from "./scanPipeline";

// ─────────────────────────────────────────────────────────────────────────────
// Image upload + AI scan pipeline
// ─────────────────────────────────────────────────────────────────────────────

export function useImageProcessor({ addPendingTile, removePending, promotePending, checkDuplicate, setLastError }: ImageProcessorProps) {
  const [isProcessing, setIsProcessing] = useState(false);

  const generateUploadUrl = useMutation(api.receipts.generateUploadUrl);
  const scanProduct = useAction(api.ai.scanProduct);

  /**
   * Shared pipeline: add pending tile, upload image, AI-scan, dedup, then
   * promote to ready or remove on failure.
   */
  const processImageUri = useCallback(
    async (uri: string, errorHint: string) => {
      setIsProcessing(true);
      haptic("medium");

      // Add pending item to queue immediately for visual feedback
      addPendingTile(uri);

      try {
        const storageId = await uploadImage(uri, await generateUploadUrl());

        // Call AI to identify product
        const parsed = await scanProduct({ storageId });

        if (!parsed.success) {
          haptic("error");
          setLastError(parsed.rejection || errorHint);
          removePending(uri);
          setIsProcessing(false);
          return null;
        }

        const product = toScannedProduct(parsed, String(storageId), uri);

        // Client-side dedup: same normalised name (or >=92% similar) + matching size
        if (checkDuplicate(product)) {
          haptic("warning");
          removePending(uri);
          setIsProcessing(false);
          return null;
        }

        // Replace pending item with ready product
        promotePending(uri, product);
        haptic("success");
        setIsProcessing(false);
        return product;
      } catch (error) {
        // Remove pending item on any error -- let caller handle the rest
        removePending(uri);
        throw error;
      }
    },
    [generateUploadUrl, scanProduct, addPendingTile, removePending, promotePending, checkDuplicate, setLastError]
  );

  return {
    isProcessing,
    setIsProcessing,
    processImageUri,
  };
}
