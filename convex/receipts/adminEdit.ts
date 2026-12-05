/** An admin correcting someone else's receipt: shop name and total only. */

import type { MutationCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { requirePermission } from "../admin/helpers";
import { normalizeStoreName } from "../lib/storeNormalizer";
import { validateReceiptInput } from "./input";

export async function adminEdit(
  ctx: MutationCtx,
  receipt: Doc<"receipts">,
  args: { storeName?: string; total?: number } & object,
) {
  // Throws unless the caller is an admin allowed to remove receipts, a stronger right than viewing them
  const admin = await requirePermission(ctx, "delete_receipts");
  const extra = Object.entries(args).filter(([key, value]) => value !== undefined && !["id", "storeName", "total"].includes(key));
  if (extra.length > 0) throw new Error("Admins can only change the shop name and total");
  validateReceiptInput(args);

  const updates: Partial<Doc<"receipts">> = {};
  if (args.storeName !== undefined) {
    updates.storeName = args.storeName;
    updates.normalizedStoreId = normalizeStoreName(args.storeName) ?? undefined;
  }
  if (args.total !== undefined) {
    if (!Number.isFinite(args.total)) throw new Error("Total must be a number");
    updates.total = args.total;
  }
  await ctx.db.patch(receipt._id, updates);
  await ctx.db.insert("adminLogs", {
    adminUserId: admin._id,
    action: "edit_receipt",
    targetType: "receipt",
    targetId: receipt._id,
    details: `Changed ${receipt.storeName} £${receipt.total} to ${updates.storeName ?? receipt.storeName} £${updates.total ?? receipt.total}`,
    createdAt: Date.now(),
  });
  return await ctx.db.get(receipt._id);
}
