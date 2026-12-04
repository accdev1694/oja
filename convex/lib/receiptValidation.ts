// Receipt validation for fraud prevention
import { getTierFromScans, checkFeatureAccess, getMaxEarningScans } from "./featureGating";
import { GenericMutationCtx } from "convex/server";
import { DataModel, Id } from "../_generated/dataModel";
import { normalizeStoreName } from "./stores/normalization";

// Generate SHA-256 hash from ArrayBuffer
export async function generateImageHash(arrayBuffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

export function isValidUKStore(storeName: string): boolean {
  if (!storeName || storeName === "Unknown Store") return false;
  
  const whitelist = [
    "tesco", "sainsbury", "asda", "morrisons", "aldi", "lidl", 
    "waitrose", "co-op", "iceland", "m&s", "ocado", "budgens", 
    "nisa", "spar", "primark"
  ];
  
  const normalized = storeName.toLowerCase().replace(/[^a-z]/g, '');
  
  for (const store of whitelist) {
    if (normalized.includes(store.replace(/[^a-z]/g, ''))) {
      return true;
    }
  }
  return false;
}

interface ScanData {
  total?: number;
  items?: { length: number };
}

export function detectAnomalousPattern(recentScans: ScanData[], newScan: ScanData): boolean {
  if (recentScans.length === 0) return false;
  
  let sameTotalCount = 0;
  let sameItemCount = 0;

  for (const scan of recentScans) {
    if (scan.total != null && scan.total > 0 && newScan.total != null && Math.abs(scan.total - newScan.total) < 0.01) {
      sameTotalCount++;
    }
    if (scan.items?.length === newScan.items?.length) {
      sameItemCount++;
    }
  }

  // If 3 or more recent scans have the exact same total, flag it
  if (sameTotalCount >= 3) return true;
  
  // If 5 or more recent scans have the exact same item count, flag it
  if (sameItemCount >= 5) return true;

  return false;
}

export interface ValidationResult {
  isValid: boolean;
  flags: string[];
  reason?: string;
}

interface ReceiptIdentity {
  receiptNumber?: string;
  purchaseTime?: string;
  storeName?: string;
  total?: number;
  purchaseDate?: string | number;
}

const MAX_EARNING_SCANS_PER_DAY = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

const storeKey = (name?: string) =>
  normalizeStoreName(name ?? "") ?? (name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const dayKey = (date: string | number) => new Date(date).toISOString().slice(0, 10);

const reference = (value?: string) => value?.toLowerCase().replace(/[^a-z0-9]/g, "") || undefined;

/** True or false when both receipts show the value, otherwise unknown. */
const matches = (a?: string, b?: string) => (a && b ? a === b : undefined);

/**
 * The same paper receipt photographed again: same shop and day, then either the
 * same total (unless both the receipt number and time prove two purchases) or the
 * same receipt number and time (when the total was misread).
 */
export function isSameReceipt(a: ReceiptIdentity, b: ReceiptIdentity): boolean {
  if (!a.purchaseDate || !b.purchaseDate) return false;
  if (dayKey(a.purchaseDate) !== dayKey(b.purchaseDate)) return false;
  if (storeKey(a.storeName) !== storeKey(b.storeName)) return false;
  const number = matches(reference(a.receiptNumber), reference(b.receiptNumber));
  const time = matches(a.purchaseTime, b.purchaseTime);
  const sameTotal = !!a.total && !!b.total && Math.abs(a.total - b.total) < 0.01;
  if (sameTotal) return !(number === false && time === false);
  return number === true && time === true;
}

interface OcrData {
  /** The receipt being validated, already saved, so it is not counted against itself */
  receiptId?: Id<"receipts">;
  receiptNumber?: string;
  purchaseTime?: string;
  imageQuality?: number;
  purchaseDate?: string | number;
  storeName?: string;
  total: number;
  items?: { unitPrice: number }[];
}

async function hasAlreadyEarned(
  ctx: GenericMutationCtx<DataModel>,
  userId: Id<"users">,
  receipt: OcrData
): Promise<boolean> {
  const dayStart = Date.parse(dayKey(receipt.purchaseDate ?? 0));
  const sameDay = await ctx.db
    .query("receiptHashes")
    .withIndex("by_user_and_date", (q) =>
      q.eq("userId", userId).gte("receiptDate", dayStart).lt("receiptDate", dayStart + DAY_MS)
    )
    .collect();

  for (const seen of sameDay) {
    if (seen.receiptId === receipt.receiptId) continue;
    const scanned = {
      storeName: seen.storeName,
      total: seen.totalAmount,
      purchaseDate: seen.receiptDate,
      receiptNumber: seen.receiptNumber,
      purchaseTime: seen.purchaseTime,
    };
    if (!isSameReceipt(scanned, receipt)) continue;
    // The points ledger outlives the receipt, so deleting it does not reset this
    const earned = await ctx.db
      .query("pointsTransactions")
      .withIndex("by_receipt_and_type", (q) => q.eq("receiptId", seen.receiptId).eq("type", "earn"))
      .first();
    if (earned) return true;
  }
  return false;
}

export async function validateReceiptData(
  ctx: GenericMutationCtx<DataModel>,
  userId: Id<"users">,
  _imageHash: string, // M1 fix: duplicate check moved to caller (hash-first pattern)
  ocrData: OcrData
): Promise<ValidationResult> {
  const flags: string[] = [];
  let isValid = true;
  let reason: string | undefined;

  // NOTE: Duplicate detection removed - caller now uses hash-first pattern:
  // 1. Check if hash exists → return early if duplicate
  // 2. Insert hash BEFORE calling this function
  // This eliminates race conditions and redundant queries.

  // 1. OCR Confidence
  if (ocrData.imageQuality != null && ocrData.imageQuality < 70) {
    flags.push("low_confidence");
  }

  // Shop, date and total are what a repeat photo is recognised by
  if (!ocrData.purchaseDate || !ocrData.total || !ocrData.storeName || ocrData.storeName === "Unknown Store") {
    flags.push("unreadable");
    return { isValid: false, flags, reason: "The shop, date and total must all be readable to earn points." };
  }

  // 2. Date validation
  if (ocrData.purchaseDate) {
    const purchaseTime = new Date(ocrData.purchaseDate).getTime();
    const now = Date.now();
    const daysOld = (now - purchaseTime) / (1000 * 60 * 60 * 24);
    
    if (daysOld > 30) {
      isValid = false;
      reason = "Receipts must be less than 30 days old.";
      flags.push("too_old");
      return { isValid, flags, reason };
    }
    if (daysOld < 0) {
      flags.push("future_date");
    }
  }

  // 3. Store validation
  if (!isValidUKStore(ocrData.storeName ?? "")) {
    flags.push("unknown_store");
  }

  // 4. Price validation
  if (ocrData.items) {
    let suspiciousPrices = 0;
    for (const item of ocrData.items) {
      if (item.unitPrice < 0.10 || item.unitPrice > 100) {
        suspiciousPrices++;
      }
    }
    if (suspiciousPrices > 0) {
      flags.push("suspicious_prices");
    }
  }

  // 5. Rate limiting (Daily), by when points were earned, not purchase date
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  // Counted from the points ledger, which deleting receipts does not clear
  const earnings = await ctx.db
    .query("pointsTransactions")
    .withIndex("by_user_and_type", (q) => q.eq("userId", userId).eq("type", "earn"))
    .order("desc")
    .take(20);
  const earnedToday = earnings.filter(
    (tx) => tx.createdAt >= todayStart.getTime() && tx.receiptId !== ocrData.receiptId
  );

  if (earnedToday.length >= MAX_EARNING_SCANS_PER_DAY) {
    isValid = false;
    reason = `Daily receipt points limit reached (max ${MAX_EARNING_SCANS_PER_DAY} per day).`;
    flags.push("rate_limited");
    return { isValid, flags, reason };
  }

  // 6. A receipt that has already earned cannot earn again from a new photo.
  // Matched on what was recorded at scan time, which later edits cannot change.
  if (await hasAlreadyEarned(ctx, userId, ocrData)) {
    flags.push("duplicate_receipt");
    return { isValid: false, flags, reason: "This receipt has already earned points." };
  }

  // 7. Pattern Detection
  const recentScans = await ctx.db
    .query("receipts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(10);

  if (detectAnomalousPattern(recentScans, ocrData)) {
    flags.push("anomalous_pattern");
  }

  return { isValid, flags, reason };
}
