/** What is worth telling the user right now, worked out from their own numbers. */

import { formatPence } from "./pence";
import { GUIDANCE_NOTE, tipFor } from "./advice";

export interface InsightCard {
  pocketId: string;
  name: string;
  limitPence: number;
  spentPence: number;
  leftPence: number;
  uncapped?: boolean;
  archived?: boolean;
  daysLeft: number;
  runsOutOn?: string;
  week?: { leftPence: number; allowancePence: number };
}

export interface InsightInput {
  today: string;
  cards: InsightCard[];
  savingsPence: number;
  hasGoal: boolean;
  unsorted: number;
  lastClose?: { sweptPence: number; withheldPence: number; lines: { name: string; savedPence: number }[] };
}

export type Tone = "good" | "watch" | "bad" | "tip";

export interface Insight {
  key: string;
  tone: Tone;
  title: string;
  body: string;
  pocketId?: string;
  /** Where a tip's idea comes from */
  basis?: string;
}

const NEARLY = 0.85;
const MOST = 5;
const TONE_RANK: Record<Tone, number> = { bad: 0, watch: 1, good: 2, tip: 3 };

export function insightsFor(input: InsightInput): Insight[] {
  const found: Insight[] = [];
  for (const c of input.cards) {
    if (c.uncapped || c.archived || c.limitPence <= 0) continue;
    if (c.leftPence < 0) {
      found.push({ key: `over:${c.pocketId}`, tone: "bad", pocketId: c.pocketId, title: `${c.name} is over its cap`, body: `You are ${formatPence(-c.leftPence)} over. Decide where to cover it from, or ease off for the last ${c.daysLeft} days.` });
    } else if (c.spentPence / c.limitPence >= NEARLY) {
      found.push({ key: `near:${c.pocketId}`, tone: "watch", pocketId: c.pocketId, title: `Nearly at your ${c.name} cap`, body: `${formatPence(c.leftPence)} left for ${c.daysLeft} more day${c.daysLeft === 1 ? "" : "s"}.` });
    } else if (c.runsOutOn) {
      found.push({ key: `pace:${c.pocketId}`, tone: "watch", pocketId: c.pocketId, title: `${c.name} may run out early`, body: `At this pace it runs out around ${c.runsOutOn}. A smaller spend each day would see it through.` });
    }
    if (c.week && c.week.leftPence < 0 && c.leftPence >= 0) {
      found.push({ key: `week:${c.pocketId}`, tone: "watch", pocketId: c.pocketId, title: `${c.name}: busy week`, body: `You are ${formatPence(-c.week.leftPence)} over this week's share. Next week's share will be a little smaller.` });
    }
  }
  const last = input.lastClose;
  if (last && last.sweptPence > 0) {
    const best = [...last.lines].sort((a, b) => b.savedPence - a.savedPence)[0];
    const where = best && best.savedPence > 0 ? ` Most came from ${best.name} (${formatPence(best.savedPence)}).` : "";
    found.push({ key: "saved", tone: "good", title: "Well done", body: `You kept ${formatPence(last.sweptPence)} under your caps last period, now in your savings.${where} Your savings pot is ${formatPence(input.savingsPence)}.` });
  }
  if (last && last.withheldPence > 0) {
    found.push({ key: "withheld", tone: "watch", title: "Some savings were held back", body: `${formatPence(last.withheldPence)} stayed in your pockets because other pockets overspent. Only real, unspent money is moved to savings.` });
  }
  if (input.unsorted > 0) {
    found.push({ key: "unsorted", tone: "watch", title: "Spends waiting for a pocket", body: `${input.unsorted} spend${input.unsorted === 1 ? "" : "s"} not sorted yet. Sorting them keeps your caps and savings honest.` });
  }
  if (!input.hasGoal && input.savingsPence > 0) {
    found.push({ key: "goal", tone: "tip", title: "Give your savings a goal", body: "A named goal, like a holiday or a rainy-day fund, makes it easier to keep saving." });
  }

  const tip = tipFor(input.today);
  found.push({ key: `tip:${tip.key}`, tone: "tip", title: tip.title, body: `${tip.body} ${GUIDANCE_NOTE}`, basis: tip.basis });
  return found.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]).slice(0, MOST);
}
