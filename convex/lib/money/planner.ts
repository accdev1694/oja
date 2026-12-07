/**
 * Turns a household's money facts into pockets and caps. It is arithmetic, not
 * AI: the figures are starting estimates the user can change, and every pound of
 * take-home pay is given a job (zero-based), with a share set aside first.
 */

import { GUIDANCE_NOTE } from "./advice";
import { apportion, formatPence } from "./pence";

export interface Household {
  adults: number;
  children: number;
  housingKind: "mortgage" | "rent" | "none";
  /** Monthly mortgage or rent */
  housingPence: number;
  /** Monthly pay after tax */
  takeHomePence: number;
  /** Other regular monthly bills */
  bills: { name: string; pence: number }[];
}

export interface PlanPocket {
  templateKey: string;
  name: string;
  capPence: number;
  reason: string;
}

export interface Plan {
  pockets: PlanPocket[];
  /** Set aside for savings each month */
  savingsPence: number;
  /** How far fixed costs and basics exceed take-home pay, when they do */
  shortfallPence: number;
  notes: string[];
}

/** Rough monthly starting points, in pence. They are estimates, not statistics. */
const GROCERIES_PER_ADULT = 20_000;
const GROCERIES_PER_CHILD = 12_000;
const CHILD_EXTRAS = 4_000;
const HOUSEHOLD_BASE = 2_500;
const HOUSEHOLD_PER_PERSON = 1_000;
const TRANSPORT_PER_ADULT = 6_000;
/** The share of take-home pay put aside first */
const SAVE_SHARE = 0.2;

const WANTS: { key: string; name: string; weight: number }[] = [
  { key: "eating", name: "Eating out", weight: 35 },
  { key: "fun", name: "Fun & leisure", weight: 30 },
  { key: "shopping", name: "Shopping", weight: 20 },
  { key: "care", name: "Personal care", weight: 15 },
];

export function planHousehold(h: Household): Plan {
  const people = h.adults + h.children;
  const fixed = (h.housingKind === "none" ? 0 : h.housingPence) + h.bills.reduce((sum, b) => sum + b.pence, 0);
  const notes: string[] = [];
  const pockets: PlanPocket[] = [];

  const basics: PlanPocket[] = [
    { templateKey: "groceries", name: "Groceries", capPence: h.adults * GROCERIES_PER_ADULT + h.children * GROCERIES_PER_CHILD, reason: "A starting estimate for food at home for your household." },
    { templateKey: "household", name: "Household", capPence: HOUSEHOLD_BASE + people * HOUSEHOLD_PER_PERSON, reason: "Cleaning, toiletries and small home needs." },
    { templateKey: "transport", name: "Transport", capPence: h.adults * TRANSPORT_PER_ADULT, reason: "Getting to work and around." },
  ];
  if (h.children > 0) basics.push({ templateKey: "children", name: "Children", capPence: h.children * CHILD_EXTRAS, reason: "Clothes, activities and school extras." });

  const free = h.takeHomePence - fixed;
  if (fixed > 0) pockets.push({ templateKey: "bills", name: "Bills & home", capPence: fixed, reason: "Your mortgage or rent and regular bills." });

  if (free <= 0) {
    notes.push("Your bills and housing are at or above your take-home pay, so there is nothing left to share out. Free, impartial help is available from MoneyHelper.");
    return { pockets, savingsPence: 0, shortfallPence: -free + basics.reduce((sum, p) => sum + p.capPence, 0), notes };
  }

  const essentials = basics.reduce((sum, p) => sum + p.capPence, 0);
  if (essentials >= free) {
    // Not enough for the usual basics: trim them evenly rather than hide it
    const trimmed = apportion(free, basics.map((p) => p.capPence));
    basics.forEach((p, i) => pockets.push({ ...p, capPence: trimmed[i], reason: `${p.reason} Trimmed to fit.` }));
    notes.push("After bills there is less than the usual basics cost, so the caps are trimmed and nothing is set aside for savings yet. Look at the biggest bills first.");
    return { pockets, savingsPence: 0, shortfallPence: essentials - free, notes };
  }

  pockets.push(...basics);
  const afterEssentials = free - essentials;
  const savingsPence = Math.min(afterEssentials, Math.floor(h.takeHomePence * SAVE_SHARE));
  const wants = afterEssentials - savingsPence;
  const shares = apportion(wants, WANTS.map((w) => w.weight));
  WANTS.forEach((w, i) => pockets.push({ templateKey: w.key, name: w.name, capPence: shares[i], reason: "Your share of what is left after bills, basics and saving." }));
  if (savingsPence < Math.floor(h.takeHomePence * SAVE_SHARE)) {
    notes.push("There was not room to set aside a full 20% for savings, so you start with what fits. Even a small, regular amount helps.");
  }
  return { pockets, savingsPence, shortfallPence: 0, notes };
}

/** How a payment arriving could be shared: savings first, then by cap. */
export function shareIncome(amountPence: number, plan: Plan): { savingsPence: number; shares: { templateKey: string; pence: number }[] } {
  const total = plan.savingsPence + plan.pockets.reduce((sum, p) => sum + p.capPence, 0);
  if (amountPence <= 0 || total <= 0) return { savingsPence: 0, shares: [] };
  const parts = apportion(amountPence, [plan.savingsPence, ...plan.pockets.map((p) => p.capPence)]);
  return { savingsPence: parts[0], shares: plan.pockets.map((p, i) => ({ templateKey: p.templateKey, pence: parts[i + 1] })) };
}

/** The plain-English summary, used when no AI explanation is available. */
export function describePlan(plan: Plan): string {
  const money = (pence: number) => formatPence(pence);
  const lines = plan.pockets.map((p) => `${p.name}: ${money(p.capPence)}`).join(", ");
  const saving = plan.savingsPence > 0 ? ` ${money(plan.savingsPence)} is set aside for savings first, so it is not left to chance.` : "";
  const short = plan.shortfallPence > 0 ? ` Costs are about ${money(plan.shortfallPence)} more than your take-home pay.` : "";
  return `Every pound of your monthly take-home pay gets a job. Suggested monthly caps: ${lines}.${saving}${short} These are starting estimates: change any cap to fit your life. ${GUIDANCE_NOTE}`;
}
