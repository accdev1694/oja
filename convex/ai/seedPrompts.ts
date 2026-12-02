/** Splits onboarding seed generation into small, differently themed batches. */

import { AI_CATEGORY_PROMPT } from "../lib/categoryNormalizer";

export const SEED_BATCH_SIZE = 40;

export interface SeedBatch {
  count: number;
  source: "local" | "cultural";
  focus: string;
}

const LOCAL_FOCUS = [
  "dairy, eggs, bread and breakfast foods",
  "fruit, vegetables, meat and fish",
  "tins, pasta, rice, sauces and cooking basics",
  "drinks, snacks and frozen food",
  "household, cleaning and toiletries",
];

export function planSeedBatches(total: number, cuisines: string[], localShare = 0.6): SeedBatch[] {
  const batches: SeedBatch[] = [];
  const localTotal = Math.round(total * localShare);
  for (let left = localTotal, i = 0; left > 0; left -= SEED_BATCH_SIZE, i++) {
    batches.push({
      count: Math.min(left, SEED_BATCH_SIZE),
      source: "local",
      focus: LOCAL_FOCUS[i % LOCAL_FOCUS.length],
    });
  }
  for (let left = total - localTotal, i = 0; left > 0; left -= SEED_BATCH_SIZE, i++) {
    batches.push({
      count: Math.min(left, SEED_BATCH_SIZE),
      source: "cultural",
      focus: `${cuisines[i % cuisines.length]} cuisine ingredients`,
    });
  }
  return batches;
}

export function buildSeedPrompt(batch: SeedBatch, country: string, avoid: string[]): string {
  return `Generate exactly ${batch.count} household stock items for a home in ${country}.
Focus only on: ${batch.focus}.
CATEGORIES: ${AI_CATEGORY_PROMPT}
${avoid.length > 0 ? `DO NOT duplicate: ${avoid.join(", ")}.\n` : ""}Return ONLY a JSON array. Each item MUST include: name, category, source ("${batch.source}"), estimatedPrice (GBP number), hasVariants (boolean), defaultSize, defaultUnit.`;
}
