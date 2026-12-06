/** The sums behind a period: what each pocket has left, and what can be saved. */

import type { Part } from "./categorize";
import { addDays, daysBetween, Period } from "./period";

export type Leftover = "save" | "roll" | "none";

export interface PocketPlan {
  pocketId: string;
  name: string;
  /** The monthly cap, before anything moved or carried in */
  capPence: number;
  leftover: Leftover;
  /** Tracked only: no cap to keep to or save from */
  uncapped?: boolean;
}

export interface Spend {
  day: string;
  parts: Part[];
}

export interface Move {
  fromPocketId?: string;
  toPocketId?: string;
  pence: number;
}

export interface PocketState extends PocketPlan {
  /** Cap plus money carried and moved in: what may be spent this period */
  limitPence: number;
  spentPence: number;
  leftPence: number;
}

export function spentByPocket(spends: Spend[], period: Period): Map<string, number> {
  const totals = new Map<string, number>();
  for (const spend of spends) {
    if (spend.day < period.start || spend.day > period.end) continue;
    for (const part of spend.parts) {
      const id = part.pocketId ?? "";
      totals.set(id, (totals.get(id) ?? 0) + part.pence);
    }
  }
  return totals;
}

export function pocketStates(
  plans: PocketPlan[],
  spends: Spend[],
  period: Period,
  moves: Move[] = [],
  carried: Map<string, number> = new Map()
): PocketState[] {
  const spent = spentByPocket(spends, period);
  return plans.map((plan) => {
    const moved = moves.reduce(
      (sum, m) => sum + (m.toPocketId === plan.pocketId ? m.pence : 0) - (m.fromPocketId === plan.pocketId ? m.pence : 0),
      0
    );
    const limitPence = Math.max(0, plan.capPence + moved + (carried.get(plan.pocketId) ?? 0));
    const spentPence = spent.get(plan.pocketId) ?? 0;
    return { ...plan, limitPence, spentPence, leftPence: limitPence - spentPence };
  });
}

/** Caps for a period joined part way through, so unused early days are not "saved". */
export function prorate(capPence: number, period: Period, joined: string): number {
  if (joined <= period.start) return capPence;
  if (joined > period.end) return 0;
  return Math.round((capPence * daysBetween(joined, period.end)) / daysBetween(period.start, period.end));
}

export interface Pace {
  daysLeft: number;
  /** What can be spent each remaining day, today included */
  perDayPence: number;
  /** Set when the present rate empties the pocket before the period ends */
  runsOutOn?: string;
}

/** `from` is the first day spending was counted, which may be after the period began. */
export function pace(state: { limitPence: number; spentPence: number }, period: Period, today: string, from = period.start): Pace {
  const first = from > period.start ? from : period.start;
  const daysLeft = today > period.end ? 0 : daysBetween(today < first ? first : today, period.end);
  const left = Math.max(0, state.limitPence - state.spentPence);
  const perDayPence = daysLeft > 0 ? Math.floor(left / daysLeft) : 0;
  const elapsed = today < first ? 0 : daysBetween(first, today > period.end ? period.end : today);
  // A few days say too little: one weekly shop would predict disaster
  if (elapsed < 5 || state.spentPence <= 0 || left <= 0 || daysLeft <= 1) return { daysLeft, perDayPence };
  const lasts = Math.floor(left / (state.spentPence / elapsed));
  return lasts < daysLeft - 1 ? { daysLeft, perDayPence, runsOutOn: addDays(today, lasts) } : { daysLeft, perDayPence };
}

export interface CloseLine {
  pocketId: string;
  name: string;
  limitPence: number;
  spentPence: number;
  savedPence: number;
  rolledPence: number;
}

export interface Close {
  lines: CloseLine[];
  sweptPence: number;
  /** Under budget somewhere, but not really saved */
  withheldPence: number;
}

/**
 * Honest sweep: what one pocket overspent comes out of what the others saved,
 * and nothing is swept that is not actually there.
 */
export function closeSums(states: PocketState[], freeCashPence?: number): Close {
  const under = states.map((s) => (s.leftover === "save" && !s.uncapped ? Math.max(0, s.leftPence) : 0));
  const saved = under.reduce((a, b) => a + b, 0);
  const overspent = states.reduce((sum, s) => sum + (s.uncapped ? 0 : Math.max(0, -s.leftPence)), 0);
  let sweptPence = Math.max(0, saved - overspent);
  if (freeCashPence !== undefined) sweptPence = Math.min(sweptPence, Math.max(0, freeCashPence));

  let remaining = sweptPence;
  const lines = states.map((s, i) => {
    const share = i === states.length - 1 || saved === 0 ? remaining : Math.min(remaining, Math.floor((sweptPence * under[i]) / saved));
    const savedPence = under[i] > 0 ? Math.min(share, under[i]) : 0;
    remaining -= savedPence;
    return {
      pocketId: s.pocketId,
      name: s.name,
      limitPence: s.limitPence,
      spentPence: s.spentPence,
      savedPence,
      rolledPence: s.leftover === "roll" && !s.uncapped ? Math.max(0, s.leftPence) : 0,
    };
  });
  // Pennies left by rounding down go to whichever pocket still has room
  for (let i = 0; remaining > 0 && i < lines.length; i++) {
    const room = Math.min(remaining, under[i] - lines[i].savedPence);
    lines[i].savedPence += room;
    remaining -= room;
  }
  return { lines, sweptPence, withheldPence: saved - sweptPence };
}

export interface ListLine {
  id: string;
  name: string;
  pence: number;
  priority?: "must-have" | "should-have" | "nice-to-have";
}

const RANK = { "nice-to-have": 0, "should-have": 1, "must-have": 2 };

/**
 * What to leave on the shelf so a shopping list fits its pocket: nice-to-haves
 * first, dearest first, and never a must-have.
 */
export function whatToDefer(lines: ListLine[], leftPence: number): { deferred: ListLine[]; shortPence: number } {
  let over = lines.reduce((sum, line) => sum + line.pence, 0) - Math.max(0, leftPence);
  if (over <= 0) return { deferred: [], shortPence: 0 };
  const candidates = lines
    .filter((l) => l.priority !== "must-have" && l.pence > 0)
    .sort((a, b) => RANK[a.priority ?? "should-have"] - RANK[b.priority ?? "should-have"] || b.pence - a.pence);
  const deferred: ListLine[] = [];
  for (const line of candidates) {
    if (over <= 0) break;
    deferred.push(line);
    over -= line.pence;
  }
  // Drop anything the later choices made unnecessary
  for (let i = deferred.length - 1; i >= 0; i--) {
    if (over + deferred[i].pence <= 0) {
      over += deferred[i].pence;
      deferred.splice(i, 1);
    }
  }
  return { deferred, shortPence: Math.max(0, over) };
}
