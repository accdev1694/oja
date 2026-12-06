import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { ScannedProduct } from "@/hooks/useProductScanner";
import { MAX_FILE_SIZE } from "./dedupHelpers";

/** Sends a local photo to Convex storage and returns its storage id. */
export async function uploadImage(uri: string, uploadUrl: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();

  // Security/Cost Control: Validate file size before upload
  if (blob.size > MAX_FILE_SIZE) {
    throw new Error("Image too large. Please take a closer photo (max 5MB).");
  }

  const response = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
  if (!response.ok) throw new Error("Upload failed");
  const { storageId } = await response.json();
  return String(storageId);
}

type ScanResult = FunctionReturnType<typeof api.ai.scanProduct>;

const text = (value: unknown) => (typeof value === "string" ? value : undefined);
const num = (value: unknown) => (typeof value === "number" ? value : undefined);

/** A successful scan as an item in the scan list. */
export function toScannedProduct(parsed: ScanResult, imageStorageId: string, localImageUri?: string): ScannedProduct {
  const source = text(parsed.sizeSource);
  return {
    name: text(parsed.name) ?? "Unknown Product",
    category: text(parsed.category) ?? "Other",
    quantity: num(parsed.quantity) ?? 1,
    size: text(parsed.size),
    unit: text(parsed.unit),
    brand: text(parsed.brand),
    estimatedPrice: num(parsed.estimatedPrice),
    priceSource: parsed.priceSource,
    confidence: num(parsed.confidence) ?? 0,
    sizeSource: source === "visible" || source === "estimated" || source === "unknown" ? source : undefined,
    imageStorageId,
    localImageUri,
    status: "ready",
  };
}

/** The reading of both sides, keeping the first photo, the count and anything the new reading lacks. */
export function mergeSides(first: ScannedProduct, both: ScannedProduct): ScannedProduct {
  const sized = both.size ? both : first;
  return {
    ...both,
    quantity: first.quantity,
    size: sized.size,
    unit: sized.unit,
    sizeSource: sized.sizeSource,
    brand: both.brand ?? first.brand,
    estimatedPrice: both.estimatedPrice ?? first.estimatedPrice,
    priceSource: both.estimatedPrice === undefined ? first.priceSource : both.priceSource,
    imageStorageId: first.imageStorageId,
    localImageUri: first.localImageUri,
  };
}
