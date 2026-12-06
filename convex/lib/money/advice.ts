/**
 * General money-habit tips, written in our own words. They draw on openly
 * documented methods and on the kind of guidance the UK's free MoneyHelper
 * service gives. This is education, not personal financial advice: it never
 * names a product, an investment or a provider.
 */

export interface Tip {
  key: string;
  title: string;
  body: string;
  /** The method or public guidance the idea comes from */
  basis: string;
}

export const GUIDANCE_NOTE = "General guidance, not personal financial advice.";

export const TIPS: Tip[] = [
  {
    key: "pay-yourself-first",
    title: "Pay yourself first",
    body: "Move a little to savings the day money arrives, before you spend. A small amount every month beats a big amount you mean to save later.",
    basis: "Pay-yourself-first budgeting",
  },
  {
    key: "give-every-pound-a-job",
    title: "Give every pound a job",
    body: "When income arrives, share all of it across your pockets, so nothing is left to drift. What is left over is a decision you made, not an accident.",
    basis: "Zero-based budgeting",
  },
  {
    key: "fifty-thirty-twenty",
    title: "A simple starting split",
    body: "A common starting point is about half of take-home pay on needs, 30% on wants and 20% on savings and debt. Use it as a rough guide and adjust it to your life.",
    basis: "50/30/20 guideline",
  },
  {
    key: "empty-envelope",
    title: "When a pocket runs dry",
    body: "An empty pocket is a signal. Either pause that spending, or move money in on purpose from a pocket that can spare it, rather than letting it slide.",
    basis: "Envelope budgeting",
  },
  {
    key: "emergency-cushion",
    title: "Build a cushion",
    body: "A common target for emergency savings is around three months of essential spending. Start with one month and build up. MoneyHelper has free guidance on this.",
    basis: "MoneyHelper guidance on emergency savings",
  },
  {
    key: "list-before-shop",
    title: "List before you shop",
    body: "Check your list against what is left in Groceries before you go. Items marked nice-to-have are the easy ones to leave for next time.",
    basis: "Planned spending",
  },
  {
    key: "free-help",
    title: "Free help with debt",
    body: "If bills or debts are getting on top of you, free, impartial help is available from MoneyHelper and from debt charities. Asking early makes more options available.",
    basis: "MoneyHelper guidance",
  },
];

/** The same tip all day, a different one tomorrow. */
export function tipFor(day: string): Tip {
  let hash = 0;
  for (const ch of day) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return TIPS[hash % TIPS.length];
}
