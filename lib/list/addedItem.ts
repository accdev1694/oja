import type { Id } from "@/convex/_generated/dataModel";

/** The new item's id when an add mutation really inserted one. */
export function addedItemId(result: unknown): Id<"listItems"> | null {
  if (!result || typeof result !== "object") return null;
  const { status, itemId } = result as { status?: unknown; itemId?: unknown };
  return status === "added" && typeof itemId === "string" ? (itemId as Id<"listItems">) : null;
}
