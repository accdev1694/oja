/** A pocket's cap, shared out over the weeks that are left. */

import type { Spend } from "./budget";
import { addDays, daysBetween, Period } from "./period";

export interface Week {
  start: string;
  end: string;
  /** What this week may take: what was left at its start over the weeks still to go */
  allowancePence: number;
  spentPence: number;
  leftPence: number;
}

const WEEK = 7;

/** Weeks run Monday to Sunday. */
export function mondayOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // Sunday is 0
  return addDays(day, -((weekday + 6) % WEEK));
}

function spentIn(spends: Spend[], pocketId: string, from: string, to: string): number {
  let total = 0;
  for (const spend of spends) {
    if (spend.day < from || spend.day > to) continue;
    for (const part of spend.parts) if ((part.pocketId ?? "") === pocketId) total += part.pence;
  }
  return total;
}

/**
 * This week's share of a pocket's cap. A week that overspends shrinks the weeks
 * after it, and one that underspends grows them, so the month still adds up.
 */
export function weekly(
  spends: Spend[],
  pocketId: string,
  limitPence: number,
  period: Period,
  today: string,
  from = period.start
): Week | undefined {
  const first = from > period.start ? from : period.start;
  if (today > period.end || today < first) return undefined;
  const monday = mondayOf(today);
  const start = monday > first ? monday : first;
  const end = addDays(monday, WEEK - 1) < period.end ? addDays(monday, WEEK - 1) : period.end;
  const before = start > period.start ? spentIn(spends, pocketId, period.start, addDays(start, -1)) : 0;
  // Whole Monday-to-Sunday weeks, counting from the Monday of the first week
  const weeksToGo = Math.max(1, Math.ceil(daysBetween(mondayOf(start), period.end) / WEEK));
  const allowancePence = Math.max(0, Math.floor((limitPence - before) / weeksToGo));
  const spentPence = spentIn(spends, pocketId, start, end);
  return { start, end, allowancePence, spentPence, leftPence: allowancePence - spentPence };
}
