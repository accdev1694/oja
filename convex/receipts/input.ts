/** Bounds and cleaning applied to receipt data sent by the app. */

import { cleanItemForStorage } from "../lib/itemNameParser";

// Input validation constants
const MAX_ITEMS = 500;
const MAX_STRING_LENGTH = 500;
const MAX_PRICE = 100000; // £100,000 max
const MIN_PRICE = 0;

/** Clean receipt items using cleanItemForStorage (Rule #13 compliance) */
export function cleanReceiptItems(items: Array<{
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  category?: string;
  size?: string;
  unit?: string;
  confidence?: number;
}>) {
  return items.map(item => {
    const cleaned = cleanItemForStorage(item.name, item.size, item.unit);
    return {
      ...item,
      name: cleaned.name,
      size: cleaned.size,
      unit: cleaned.unit,
      // Clamp prices to valid bounds
      unitPrice: Math.max(MIN_PRICE, Math.min(MAX_PRICE, item.unitPrice)),
      totalPrice: Math.max(MIN_PRICE, Math.min(MAX_PRICE, item.totalPrice)),
      quantity: Math.max(0, Math.min(9999, item.quantity)),
    };
  });
}

/** Validate receipt input bounds (H2 fix) */
export function validateReceiptInput(args: {
  storeName?: string;
  storeAddress?: string;
  items?: unknown[];
  total?: number;
  subtotal?: number;
  tax?: number;
}) {
  if (args.storeName && args.storeName.length > MAX_STRING_LENGTH) {
    throw new Error(`Store name exceeds ${MAX_STRING_LENGTH} characters`);
  }
  if (args.storeAddress && args.storeAddress.length > MAX_STRING_LENGTH) {
    throw new Error(`Store address exceeds ${MAX_STRING_LENGTH} characters`);
  }
  if (args.items && args.items.length > MAX_ITEMS) {
    throw new Error(`Too many items (max ${MAX_ITEMS})`);
  }
  if (args.total !== undefined && (args.total < MIN_PRICE || args.total > MAX_PRICE)) {
    throw new Error(`Total must be between ${MIN_PRICE} and ${MAX_PRICE}`);
  }
  if (args.subtotal !== undefined && (args.subtotal < MIN_PRICE || args.subtotal > MAX_PRICE)) {
    throw new Error(`Subtotal must be between ${MIN_PRICE} and ${MAX_PRICE}`);
  }
  if (args.tax !== undefined && (args.tax < MIN_PRICE || args.tax > MAX_PRICE)) {
    throw new Error(`Tax must be between ${MIN_PRICE} and ${MAX_PRICE}`);
  }
}
