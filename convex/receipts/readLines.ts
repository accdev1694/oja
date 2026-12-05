import { cleanReceiptItems } from "./input";

type Parsed = Parameters<typeof cleanReceiptItems>[0];

/** The reader's item lines, cleaned the same way a saved receipt's are. */
export function toReadLines(items: Parsed) {
  return cleanReceiptItems(items.slice(0, 500)).map(({ name, quantity, unitPrice, category, size, unit }) => ({
    name,
    quantity,
    unitPrice,
    ...(category && { category }),
    ...(size && { size }),
    ...(unit && { unit }),
  }));
}
