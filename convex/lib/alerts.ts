import { GenericMutationCtx } from "convex/server";
import { DataModel } from "../_generated/dataModel";

type MutationCtx = GenericMutationCtx<DataModel>;

/**
 * Centralized alert system: records an alert, shown in Admin > Monitoring.
 */
export async function sendAlert(
  ctx: MutationCtx,
  args: {
    type: string;
    message: string;
    severity: "info" | "warning" | "critical";
    metadata?: Record<string, unknown>;
  }
) {
  await ctx.db.insert("adminAlerts", {
    alertType: args.type,
    message: args.message,
    severity: args.severity,
    metadata: args.metadata,
    isResolved: false,
    createdAt: Date.now(),
  });

  return { success: true };
}
