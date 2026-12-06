/**
 * Budget periods run from one payday to the next. Days are plain "YYYY-MM-DD"
 * strings, as banks print them, so no time zone can move a spend between months.
 */

export interface Period {
  start: string;
  /** Last day included */
  end: string;
}

const DAY = 86_400_000;
export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const text = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function isDay(day: string): boolean {
  return DAY_PATTERN.test(day) && !Number.isNaN(utc(day)) && text(utc(day)) === day;
}

export const addDays = (day: string, count: number) => text(utc(day) + count * DAY);

/** Days from `from` to `to`, counting both. */
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY) + 1;

/** Paydays above the 28th would skip February. */
export const clampStartDay = (day: number) => Math.min(28, Math.max(1, Math.round(day) || 1));

const monthStart = (year: number, month: number, startDay: number) => text(Date.UTC(year, month, startDay));

export function periodOf(day: string, startDay: number): Period {
  const date = new Date(utc(day));
  const first = clampStartDay(startDay);
  const month = date.getUTCMonth() - (date.getUTCDate() < first ? 1 : 0);
  const start = monthStart(date.getUTCFullYear(), month, first);
  const next = monthStart(date.getUTCFullYear(), month + 1, first);
  return { start, end: addDays(next, -1) };
}

export const nextPeriod = (period: Period, startDay: number) => periodOf(addDays(period.end, 1), startDay);
export const previousPeriod = (period: Period, startDay: number) => periodOf(addDays(period.start, -1), startDay);

const lastSunday = (year: number, month: number) => {
  const end = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, end.getUTCDate() - end.getUTCDay(), 1);
};

/** The calendar day in the UK at this moment, summer time included. */
export function ukDay(ms: number = Date.now()): string {
  const year = new Date(ms).getUTCFullYear();
  const summer = ms >= lastSunday(year, 2) && ms < lastSunday(year, 9);
  return text(ms + (summer ? 3_600_000 : 0));
}
