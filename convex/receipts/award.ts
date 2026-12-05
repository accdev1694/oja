/** Points for a newly saved receipt, judged only on what the server read from its photo. */

import { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { validateReceiptData } from "../lib/receiptValidation";
import { numberKey } from "../lib/receiptMatch";
import { processEarnPoints } from "../points";

/** Returns false when this photo has been saved before. */
export async function awardScanPoints(
  ctx: MutationCtx,
  userId: Id<"users">,
  receiptId: Id<"receipts">,
  imageHash: string,
  reading: Doc<"receiptReadings"> | undefined,
  items: { unitPrice: number }[]
): Promise<boolean> {
  // Check for a duplicate photo first, then record the hash before validating
  const existing = await ctx.db.query("receiptHashes").withIndex("by_hash", (q) => q.eq("imageHash", imageHash)).first();
  if (existing) {
    await ctx.db.patch(receiptId, { fraudFlags: ["duplicate_hash"] });
    return false;
  }
  if (!reading) {
    await ctx.db.patch(receiptId, { fraudFlags: ["unverified"] });
    return true;
  }

  const purchaseDate = reading.purchaseDate ? Date.parse(reading.purchaseDate) : undefined;
  const { receiptNumber, purchaseTime } = reading.details;
  await ctx.db.insert("receiptHashes", {
    userId,
    imageHash,
    receiptId,
    storeName: reading.storeName,
    receiptDate: purchaseDate,
    totalAmount: reading.total,
    receiptNumber,
    numberKey: numberKey(receiptNumber),
    purchaseTime,
    ocrConfidence: reading.imageQuality,
    firstSeenAt: Date.now(),
    createdAt: Date.now(),
  });

  const validation = await validateReceiptData(ctx, userId, imageHash, {
    receiptId,
    receiptNumber,
    purchaseTime,
    storeName: reading.storeName,
    total: reading.total,
    purchaseDate,
    items,
    imageQuality: reading.imageQuality,
  });
  const points = validation.isValid ? await processEarnPoints(ctx, userId, receiptId) : undefined;
  await ctx.db.patch(receiptId, {
    fraudFlags: validation.flags,
    ...(points?.earned && {
      earnedPoints: true,
      pointsEarned: (points.pointsAmount ?? 0) + (points.bonusPoints || 0) + (points.eventBonus || 0),
    }),
  });
  return true;
}
