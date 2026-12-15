/** Reading the ledger: balances, spends and matching one payment seen twice. */

import { merchantKey, Part } from "./categorize";
import type { Spend } from "./budget";
import { daysBetween } from "./period";
import { normalizeStoreName } from "../storeNormalizer";

export interface Entry {
  day: string;
  direction: "in" | "out";
  pence: number;
  merchant: string;
  parts: Part[];
  transfer?: boolean;
  source: "manual" | "receipt" | "import" | "bank";
  externalId?: string;
  receiptId?: string;
  createdAt: number;
}

/** Spending as pockets see it. A refund into a pocket gives its money back. */
export function spendsOf(entries: Entry[]): Spend[] {
  return entries
    .filter((e) => !e.transfer && (e.direction === "out" || e.parts.some((p) => p.pocketId)))
    .map((e) => ({
      day: e.day,
      parts: e.direction === "out" ? e.parts : e.parts.filter((p) => p.pocketId).map((p) => ({ ...p, pence: -p.pence })),
    }));
}

export interface Opening {
  balancePence?: number;
  balanceDay?: string;
  balanceSetAt?: number;
}

/** What the user holds now: what they said they had, plus everything since. */
export function balanceAt(opening: Opening, entries: Entry[], upTo?: string): number | undefined {
  const { balancePence, balanceDay, balanceSetAt = 0 } = opening;
  if (balancePence === undefined || !balanceDay) return undefined;
  return entries.reduce((total, e) => {
    const since = e.day > balanceDay || (e.day === balanceDay && e.createdAt > balanceSetAt);
    if (!since || e.transfer || (upTo && e.day > upTo)) return total;
    return total + (e.direction === "in" ? e.pence : -e.pence);
  }, balancePence);
}

/** Whole days between two days (0 for the same day). */
export const daysApart = (a: string, b: string) => (a <= b ? daysBetween(a, b) : daysBetween(b, a)) - 1;

/** Two figures are for the same shop when they are near: within £2, or 10% if that is more. */
export const closeFigures = (a: number, b: number) => Math.abs(a - b) <= Math.max(200, Math.round(Math.max(a, b) * 0.1));

/** Card payments reach a statement up to a few days after the till. */
const SETTLES_WITHIN = 3;

export function samePayee(a: string, b: string): boolean {
  const [x, y] = [normalizeStoreName(a), normalizeStoreName(b)];
  if (x && y) return x === y;
  const [k, l] = [merchantKey(a), merchantKey(b)];
  return !!k && !!l && (k.includes(l) || l.includes(k));
}

/**
 * Finds the entry that is the same payment as an incoming one, so a receipt and
 * its bank line count once. Only entries from a different kind of source match.
 */
export function findTwin<E extends Entry>(incoming: Omit<Entry, "createdAt" | "parts">, entries: E[]): E | undefined {
  const fromBank = incoming.source === "import" || incoming.source === "bank";
  const scored = entries.flatMap((entry) => {
    const open = fromBank ? !entry.externalId : !entry.receiptId && entry.source !== "receipt";
    if (!open || entry.direction !== incoming.direction || entry.pence !== incoming.pence) return [];
    const apart = entry.day <= incoming.day ? daysBetween(entry.day, incoming.day) - 1 : daysBetween(incoming.day, entry.day) - 1;
    const named = samePayee(entry.merchant, incoming.merchant);
    if (apart > SETTLES_WITHIN || !named) return [];
    return [{ entry, score: (named ? 0 : 10) + apart }];
  });
  return scored.sort((a, b) => a.score - b.score)[0]?.entry;
}

const OWN_MONEY = /\b(to|from) (my )?(savings|pot|space|isa)\b|\bsavings? (pot|account)\b|\bpot transfer\b|\bown account\b|\btransfer (to|from) (savings|pot)\b/i;

/** Money moved between a person's own accounts is not spending. */
export const looksLikeOwnTransfer = (merchant: string) => OWN_MONEY.test(merchant);
