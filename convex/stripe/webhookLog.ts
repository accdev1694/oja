/** Bookkeeping that stops a Stripe webhook event being applied twice. */
import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

export const checkWebhookProcessed = internalQuery({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db.query("processedWebhooks").withIndex("by_event_id", q => q.eq("eventId", args.eventId)).first();
  },
});

export const markWebhookProcessing = internalMutation({
  args: { eventId: v.string(), eventType: v.string() },
  handler: async (ctx, args) => {
    // Atomic check-and-insert to prevent a race between deliveries.
    const existing = await ctx.db
      .query("processedWebhooks")
      .withIndex("by_event_id", (q) => q.eq("eventId", args.eventId))
      .first();

    // A failed event must run again when Stripe retries it.
    if (existing?.status === "failed") {
      await ctx.db.patch(existing._id, { status: "processing", processedAt: Date.now() });
      return { alreadyExists: false, status: "processing" };
    }

    if (existing) {
      return { alreadyExists: true, status: existing.status };
    }

    await ctx.db.insert("processedWebhooks", {
      eventId: args.eventId,
      eventType: args.eventType,
      processedAt: Date.now(),
      status: "processing",
    });

    return { alreadyExists: false, status: "processing" };
  },
});

export const markWebhookComplete = internalMutation({
  args: { eventId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("processedWebhooks").withIndex("by_event_id", q => q.eq("eventId", args.eventId)).first();
    if (existing) await ctx.db.patch(existing._id, { status: "completed", processedAt: Date.now() });
  },
});

export const markWebhookFailed = internalMutation({
  args: { eventId: v.string(), error: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("processedWebhooks").withIndex("by_event_id", q => q.eq("eventId", args.eventId)).first();
    if (existing) await ctx.db.patch(existing._id, { status: "failed", error: args.error, processedAt: Date.now() });
  },
});
