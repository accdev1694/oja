/** Run AI generation in small batches so one bad reply cannot lose the rest. */

import { api } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import type { AICallMetrics } from "../lib/aiTracking";

export interface BatchOutcome<T> {
  items: T[];
  metrics: AICallMetrics[];
  failed: number;
}

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Parse a JSON reply that should be an array (or an object wrapping one). */
export function parseJsonArray(text: string): Record<string, unknown>[] {
  const parsed: unknown = JSON.parse(text);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? Object.values(parsed).find(Array.isArray)
      : undefined;
  if (!list) throw new Error("AI response is not an array");
  return list.filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
}

export async function runJsonBatches<I, T>(
  inputs: I[],
  run: (input: I) => Promise<{ result: T[]; metrics: AICallMetrics }>,
  concurrency: number
): Promise<BatchOutcome<T>> {
  const outcome: BatchOutcome<T> = { items: [], metrics: [], failed: 0 };
  for (const group of chunk(inputs, concurrency)) {
    const settled = await Promise.allSettled(group.map(run));
    for (const s of settled) {
      if (s.status === "fulfilled") {
        outcome.items.push(...s.value.result);
        outcome.metrics.push(s.value.metrics);
      } else {
        outcome.failed++;
        console.warn("[runJsonBatches] batch failed:", s.reason);
      }
    }
  }
  return outcome;
}

/**
 * Record usage for a batched generation. The first call counts against the
 * user's monthly cap; the rest go to "<feature>_batch" so one generation costs
 * one credit while the daily Gemini request meter still sees every call.
 */
export async function trackBatchUsage(
  ctx: ActionCtx,
  feature: string,
  metrics: AICallMetrics[]
): Promise<void> {
  for (const [i, m] of metrics.entries()) {
    await ctx.runMutation(api.aiUsage.trackAICall, {
      feature: i === 0 ? feature : `${feature}_batch`,
      provider: m.provider,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
      estimatedCostUsd: m.estimatedCostUsd,
      isVision: false,
      isFallback: m.isFallback,
    });
  }
}
