import type { Doc } from "../_generated/dataModel";
import { cleanItemForStorage } from "../lib/itemNameParser";
import { normalizeStoreName } from "../lib/storeNormalizer";

/**
 * Shared price data is only taken from receipts the server read from a photo.
 * `details` is set from that reading and nothing the app sends can set it.
 */
export function pricesCanBeShared(receipt: Pick<Doc<"receipts">, "details" | "fraudFlags">): boolean {
  return !!receipt.details && !receipt.fraudFlags?.some((flag) => REPEAT_FLAGS.includes(flag));
}

/** A receipt already seen (same photo, same receipt, or very likely the same) must not count twice. */
const REPEAT_FLAGS = ["duplicate_hash", "duplicate_receipt", "possible_duplicate"];

type ReadLine = NonNullable<Doc<"receipts">["readLines"]>[number];
type SavedLine = { name: string; unitPrice: number; size?: string; unit?: string };

function lineKey(line: SavedLine) {
  const { name, size } = cleanItemForStorage(line.name, line.size, line.unit);
  const plain = (text?: string) => (text ?? "").toLowerCase().replace(/\s+/g, "");
  return `${plain(name)}|${plain(size)}|${line.unitPrice.toFixed(2)}`;
}

/**
 * The lines that may be shared: those the server read which the saved receipt
 * still holds unchanged. Anything typed or edited in the app stays private, and
 * what is returned is the server's reading, not the app's copy.
 */
export function sharedLines(
  receipt: Pick<Doc<"receipts">, "details" | "fraudFlags" | "readLines">,
  saved: SavedLine[],
): ReadLine[] {
  if (!pricesCanBeShared(receipt)) return [];
  const unused = (receipt.readLines ?? []).map((line) => ({ line, key: lineKey(line) }));
  return saved.flatMap((item) => {
    const at = unused.findIndex((read) => read.key === lineKey(item));
    return at < 0 ? [] : [unused.splice(at, 1)[0].line];
  });
}

/**
 * The shop a receipt match may teach everyone about, or null when the line is not
 * one the server read. The app can edit the receipt's own shop name, so it is not used.
 */
export function mappingStore(receipt: Doc<"receipts">, name: string, unitPrice: number): string | null {
  const line = receipt.items.find((item) => item.name === name && item.unitPrice === unitPrice);
  if (!line || sharedLines(receipt, [line]).length === 0) return null;
  return normalizeStoreName(receipt.readStoreName ?? "") ?? null;
}
