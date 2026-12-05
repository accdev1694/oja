import type { ActionCtx } from "../_generated/server";

const CHUNK = 8192;
const MAX_BYTES = 10 * 1024 * 1024;

/** A stored photo as base64, converted in chunks to avoid running out of memory. */
export async function storedImageBase64(ctx: ActionCtx, storageId: string): Promise<string> {
  const url = await ctx.storage.getUrl(storageId);
  if (!url) throw new Error("Failed to get image URL");
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) throw new Error("Photo is too large");
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += CHUNK) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, Math.min(i + CHUNK, bytes.byteLength))));
  }
  return btoa(chunks.join(""));
}
