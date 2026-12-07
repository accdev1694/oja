/** Reads a bank statement saved as CSV. UK banks differ in headings, not in kind. */

import { merchantKey } from "./categorize";
import { parsePence } from "./pence";
import { isDay } from "./period";

export interface Transaction {
  day: string;
  pence: number;
  direction: "in" | "out";
  merchant: string;
  /** Steady across re-imports of the same lines */
  externalId: string;
}

export interface Statement {
  transactions: Transaction[];
  /** Data lines that could not be read */
  skipped: number;
}

export const MAX_STATEMENT_CHARS = 600_000;

export function parseCsv(text: string): string[][] {
  const first = text.slice(0, text.indexOf("\n") + 1 || text.length);
  const delimiter = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (c === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.trim()]);
  return rows.filter((r) => r.some(Boolean));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** UK order: the day comes first. */
export function parseDay(text: string): string | undefined {
  const value = text.trim();
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return checked(iso[1], iso[2], iso[3]);
  const uk = value.match(/^(\d{1,2})[/. -](\d{1,2}|[A-Za-z]{3,9})[/. -](\d{2}|\d{4})(?!\d)/);
  if (!uk) return undefined;
  const month = /^\d+$/.test(uk[2]) ? Number(uk[2]) : MONTHS.indexOf(uk[2].slice(0, 3).toLowerCase()) + 1;
  return checked(uk[3].length === 2 ? `20${uk[3]}` : uk[3], String(month), uk[1]);
}

function checked(year: string, month: string, day: string) {
  const result = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isDay(result) ? result : undefined;
}

interface Columns {
  day: number;
  words: number[];
  amount?: number;
  out?: number;
  in?: number;
  state?: number;
  currency?: number;
}

const find = (headings: string[], ...names: RegExp[]) => {
  for (const name of names) {
    const at = headings.findIndex((h) => name.test(h));
    if (at >= 0) return at;
  }
  return undefined;
};

export function columnsOf(row: string[]): Columns | undefined {
  const headings = row.map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
  const day = find(headings, /^(transaction |posting )?date$/, /^completed date$/, /date/);
  const out = find(headings, /^(paid out|money out|debit amount|debit)( \(.*\))?$/);
  const income = find(headings, /^(paid in|money in|credit amount|credit)( \(.*\))?$/);
  const amount = find(headings, /^amount( \(.*\))?$/, /^value$/, /^local amount$/);
  if (day === undefined || (amount === undefined && out === undefined && income === undefined)) return undefined;
  const words = [
    find(headings, /^name$/, /^counter ?party$/, /^merchant( name)?$/),
    find(headings, /^(transaction )?description$/, /^details$/, /^narrative$/, /^memo$/, /^transaction type$/),
    find(headings, /^reference$/),
  ].filter((at): at is number => at !== undefined);
  return { day, words, amount, out, in: income, state: find(headings, /^state$/), currency: find(headings, /^currency$/) };
}

/** Some banks send no headings at all: date, description, amount. */
const HEADLESS: Columns = { day: 0, words: [1], amount: 2 };

function signedPence(row: string[], columns: Columns): number | undefined {
  const out = columns.out === undefined ? undefined : parsePence(row[columns.out] ?? "");
  if (out) return -Math.abs(out);
  const income = columns.in === undefined ? undefined : parsePence(row[columns.in] ?? "");
  if (income) return Math.abs(income);
  return columns.amount === undefined ? undefined : parsePence(row[columns.amount] ?? "");
}

export function transactionId(day: string, signed: number, merchant: string, occurrence: number): string {
  return `csv:${day}:${signed}:${merchantKey(merchant) || merchant.toLowerCase().slice(0, 40)}:${occurrence}`;
}

export function readStatement(text: string): Statement {
  if (text.length > MAX_STATEMENT_CHARS) throw new Error("That file is too large. Export a shorter date range.");
  const rows = parseCsv(text.replace(/^﻿/, ""));
  const headingAt = rows.slice(0, 15).findIndex((r) => columnsOf(r));
  const columns = headingAt >= 0 ? columnsOf(rows[headingAt])! : rows[0] && parseDay(rows[0][0] ?? "") ? HEADLESS : undefined;
  if (!columns) throw new Error("No date and amount columns were found in that file.");

  const seen = new Map<string, number>();
  const transactions: Transaction[] = [];
  let skipped = 0;
  for (const row of rows.slice(headingAt + 1)) {
    const day = parseDay(row[columns.day] ?? "");
    const signed = signedPence(row, columns);
    const state = columns.state === undefined ? "" : (row[columns.state] ?? "").toUpperCase();
    const currency = columns.currency === undefined ? "" : (row[columns.currency] ?? "").toUpperCase();
    if (!day || !signed || (state && state !== "COMPLETED") || (currency && currency !== "GBP")) {
      skipped++;
      continue;
    }
    const merchant = (columns.words.map((at) => row[at]).find(Boolean) ?? "Unnamed payment").slice(0, 80);
    const base = transactionId(day, signed, merchant, 0);
    const occurrence = seen.get(base) ?? 0;
    seen.set(base, occurrence + 1);
    transactions.push({
      day,
      pence: Math.abs(signed),
      direction: signed < 0 ? "out" : "in",
      merchant,
      externalId: transactionId(day, signed, merchant, occurrence),
    });
  }
  return { transactions, skipped };
}
