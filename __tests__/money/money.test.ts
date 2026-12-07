import { apportion, assertAmount, formatPence, parsePence } from "../../convex/lib/money/pence";
import { addDays, clampStartDay, daysBetween, isDay, nextPeriod, periodOf, previousPeriod } from "../../convex/lib/money/period";
import { closeSums, PocketState, whatToDefer } from "../../convex/lib/money/budget";
import { balanceAt, Entry, findTwin } from "../../convex/lib/money/ledger";
import { guessPocketKey, merchantKey } from "../../convex/lib/money/categorize";
import { parseCsv, parseDay, readStatement } from "../../convex/lib/money/statement";
import { mondayOf, weekly } from "../../convex/lib/money/weekly";
import { insightsFor, InsightCard } from "../../convex/lib/money/insights";
import { tipFor, GUIDANCE_NOTE } from "../../convex/lib/money/advice";
import { planHousehold, shareIncome, describePlan, Household } from "../../convex/lib/money/planner";

describe("pence", () => {
  it("formats and parses what people and banks write", () => {
    expect(formatPence(123456)).toBe("£1,234.56");
    expect(formatPence(-5)).toBe("-£0.05");
    expect(parsePence("£1,234.50")).toBe(123450);
    expect(parsePence("(4.20)")).toBe(-420);
    expect(parsePence("-3")).toBe(-300);
    expect(parsePence("abc")).toBeUndefined();
    expect(parsePence("")).toBeUndefined();
  });

  it("rejects bad amounts", () => {
    expect(() => assertAmount(0)).toThrow();
    expect(() => assertAmount(1.5)).toThrow();
    expect(() => assertAmount(-1)).toThrow();
    expect(assertAmount(0, { allowZero: true })).toBe(0);
  });

  it("apportions to the exact total", () => {
    const parts = apportion(100, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
  });
});

describe("periods", () => {
  it("runs payday to payday", () => {
    expect(periodOf("2026-12-06", 25)).toEqual({ start: "2026-11-25", end: "2026-12-24" });
    expect(periodOf("2026-12-25", 25)).toEqual({ start: "2026-12-25", end: "2027-01-24" });
    expect(periodOf("2026-02-10", 1)).toEqual({ start: "2026-02-01", end: "2026-02-28" });
  });

  it("chains next and previous without gaps", () => {
    const p = periodOf("2026-12-06", 15);
    expect(addDays(p.end, 1)).toBe(nextPeriod(p, 15).start);
    expect(addDays(previousPeriod(p, 15).end, 1)).toBe(p.start);
  });

  it("validates days and clamps paydays", () => {
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("2026-02-28")).toBe(true);
    expect(clampStartDay(31)).toBe(28);
    expect(clampStartDay(0)).toBe(1);
    expect(daysBetween("2026-12-01", "2026-12-01")).toBe(1);
  });
});

const state = (pocketId: string, limitPence: number, spentPence: number, extra: Partial<PocketState> = {}): PocketState => ({
  pocketId, name: pocketId, capPence: limitPence, leftover: "save", limitPence, spentPence, leftPence: limitPence - spentPence, ...extra,
});

describe("honest sweep", () => {
  it("saves what is kept under caps", () => {
    const close = closeSums([state("a", 5000, 3000), state("b", 2000, 2000)]);
    expect(close.sweptPence).toBe(2000);
    expect(close.withheldPence).toBe(0);
  });

  it("lets an overspend reduce what is swept", () => {
    const close = closeSums([state("a", 5000, 3000), state("b", 2000, 3500)]);
    expect(close.sweptPence).toBe(500);
    expect(close.withheldPence).toBe(1500);
  });

  it("never sweeps more than the free cash", () => {
    expect(closeSums([state("a", 5000, 0)], 1200).sweptPence).toBe(1200);
    expect(closeSums([state("a", 5000, 0)], -50).sweptPence).toBe(0);
  });

  it("ignores uncapped pockets and rolls over by choice", () => {
    const close = closeSums([state("a", 0, 9000, { uncapped: true }), state("b", 3000, 1000, { leftover: "roll" })]);
    expect(close.sweptPence).toBe(0);
    expect(close.lines[1].rolledPence).toBe(2000);
  });

  it("splits the swept money without losing a penny", () => {
    const close = closeSums([state("a", 1000, 0), state("b", 1000, 0), state("c", 1000, 0)], 1000);
    expect(close.lines.reduce((sum, l) => sum + l.savedPence, 0)).toBe(1000);
  });
});

describe("what to defer on a shopping list", () => {
  const line = (id: string, pence: number, priority?: "must-have" | "should-have" | "nice-to-have") => ({ id, name: id, pence, priority });

  it("defers nothing when it fits", () => {
    expect(whatToDefer([line("a", 500)], 1000)).toEqual({ deferred: [], shortPence: 0 });
  });

  it("drops nice-to-haves first and never a must-have", () => {
    const { deferred, shortPence } = whatToDefer([line("milk", 300, "must-have"), line("crisps", 250, "nice-to-have"), line("wine", 800, "nice-to-have")], 700);
    expect(deferred.map((d) => d.id)).toEqual(["wine"]);
    expect(shortPence).toBe(0);
  });

  it("reports what is still short when only must-haves are left", () => {
    const { deferred, shortPence } = whatToDefer([line("a", 900, "must-have")], 500);
    expect(deferred).toEqual([]);
    expect(shortPence).toBe(400);
  });
});

const entry = (e: Partial<Entry>): Entry => ({
  day: "2026-12-01", direction: "out", pence: 500, merchant: "Tesco", parts: [], source: "manual", createdAt: 1, ...e,
});

describe("ledger", () => {
  it("derives the balance from the opening balance and later entries", () => {
    const opening = { balancePence: 10000, balanceDay: "2026-12-01", balanceSetAt: 5 };
    const rows = [
      entry({ day: "2026-12-01", createdAt: 1, pence: 999 }), // before it was set: already inside the balance
      entry({ day: "2026-12-02", pence: 500 }),
      entry({ day: "2026-12-03", direction: "in", pence: 2000 }),
      entry({ day: "2026-12-04", pence: 700, transfer: true }),
    ];
    expect(balanceAt(opening, rows)).toBe(11500);
    expect(balanceAt({}, rows)).toBeUndefined();
  });

  it("matches a receipt to its bank line once", () => {
    const receipt = entry({ source: "receipt", receiptId: "r1", day: "2026-12-01", merchant: "Tesco Extra" });
    const bank = { day: "2026-12-02", direction: "out" as const, pence: 500, merchant: "TESCO STORES 1234", source: "import" as const };
    expect(findTwin(bank, [receipt])).toBe(receipt);
    expect(findTwin({ ...bank, pence: 501 }, [receipt])).toBeUndefined();
    expect(findTwin({ ...bank, day: "2026-12-09" }, [receipt])).toBeUndefined();
  });

  it("does not match two bank lines to each other", () => {
    const first = entry({ source: "import", externalId: "x" });
    expect(findTwin({ day: "2026-12-01", direction: "out", pence: 500, merchant: "Tesco", source: "import" }, [first])).toBeUndefined();
  });
});

describe("categorise", () => {
  it("guesses UK merchants", () => {
    expect(guessPocketKey("TESCO STORES 2231")).toBe("groceries");
    expect(guessPocketKey("TFL TRAVEL CH")).toBe("transport");
    expect(guessPocketKey("zzz unknown")).toBeUndefined();
  });

  it("keys the same payee the same way", () => {
    expect(merchantKey("TESCO STORES 2231")).toBe(merchantKey("Tesco Stores 9981"));
  });
});

describe("statement import", () => {
  it("reads quoted CSV", () => {
    expect(parseCsv('a,"b, c"\n1,2')).toEqual([["a", "b, c"], ["1", "2"]]);
  });

  it("reads UK dates", () => {
    expect(parseDay("03/12/2026")).toBe("2026-12-03");
    expect(parseDay("2026-12-03")).toBe("2026-12-03");
    expect(parseDay("nonsense")).toBeUndefined();
  });

  it("reads a paid in / paid out statement", () => {
    const csv = "Date,Description,Paid out,Paid in\n01/12/2026,TESCO STORES,12.50,\n02/12/2026,SALARY,,1500.00\n";
    const { transactions, skipped } = readStatement(csv);
    expect(skipped).toBe(0);
    expect(transactions.map((t) => [t.day, t.direction, t.pence])).toEqual([["2026-12-01", "out", 1250], ["2026-12-02", "in", 150000]]);
  });

  it("gives identical ids on re-import and distinct ids to identical lines", () => {
    const csv = "Date,Description,Amount\n01/12/2026,COSTA,-3.00\n01/12/2026,COSTA,-3.00\n";
    const a = readStatement(csv).transactions;
    const b = readStatement(csv).transactions;
    expect(a.map((t) => t.externalId)).toEqual(b.map((t) => t.externalId));
    expect(new Set(a.map((t) => t.externalId)).size).toBe(2);
  });

  it("counts lines it cannot read", () => {
    const { transactions, skipped } = readStatement("Date,Description,Amount\nnot a date,X,1\n01/12/2026,OK,-1\n");
    expect(transactions).toHaveLength(1);
    expect(skipped).toBe(1);
  });
});


describe("weekly budgets", () => {
  const period = { start: "2026-12-01", end: "2026-12-31" };
  const spend = (day: string, pence: number) => ({ day, parts: [{ pocketId: "g", pence }] });

  it("starts weeks on Monday", () => {
    expect(mondayOf("2026-12-06")).toBe("2026-11-30"); // Sunday
    expect(mondayOf("2026-12-07")).toBe("2026-12-07"); // Monday
  });

  it("shares the cap over the weeks that are left", () => {
    const week = weekly([], "g", 20000, period, "2026-12-08")!;
    expect(week.start).toBe("2026-12-07");
    expect(week.allowancePence).toBe(Math.floor(20000 / 4));
    expect(week.leftPence).toBe(week.allowancePence);
  });

  it("shrinks later weeks after an overspend", () => {
    const calm = weekly([], "g", 20000, period, "2026-12-14")!;
    const after = weekly([spend("2026-12-08", 12000)], "g", 20000, period, "2026-12-14")!;
    expect(after.allowancePence).toBeLessThan(calm.allowancePence);
  });

  it("counts only this pocket's spend this week", () => {
    const week = weekly([spend("2026-12-08", 500), { day: "2026-12-08", parts: [{ pocketId: "x", pence: 900 }] }], "g", 20000, period, "2026-12-09")!;
    expect(week.spentPence).toBe(500);
  });

  it("says nothing outside the period", () => {
    expect(weekly([], "g", 20000, period, "2027-01-02")).toBeUndefined();
  });
});

describe("insights and guidance", () => {
  const card = (c: Partial<InsightCard>): InsightCard => ({ pocketId: "g", name: "Groceries", limitPence: 10000, spentPence: 0, leftPence: 10000, daysLeft: 10, ...c });
  const base = { today: "2026-12-10", savingsPence: 0, hasGoal: true, unsorted: 0 };

  it("flags a pocket over its cap first", () => {
    const list = insightsFor({ ...base, cards: [card({ spentPence: 11000, leftPence: -1000 }), card({ pocketId: "h", name: "Fun", spentPence: 9000, leftPence: 1000 })] });
    expect(list[0].tone).toBe("bad");
    expect(list[0].title).toContain("Groceries");
    expect(list.some((i) => i.key === "near:h")).toBe(true);
  });

  it("celebrates what was saved and names the best pocket", () => {
    const list = insightsFor({ ...base, savingsPence: 5000, cards: [], lastClose: { sweptPence: 5000, withheldPence: 0, lines: [{ name: "Fun", savedPence: 3000 }, { name: "Groceries", savedPence: 2000 }] } });
    const good = list.find((i) => i.key === "saved")!;
    expect(good.body).toContain("£50.00");
    expect(good.body).toContain("Fun");
  });

  it("stays quiet about uncapped pockets and always carries the guidance note on tips", () => {
    const list = insightsFor({ ...base, cards: [card({ uncapped: true, limitPence: 0, spentPence: 9000, leftPence: -9000 })] });
    expect(list.every((i) => i.tone === "tip")).toBe(true);
    expect(list[0].body).toContain(GUIDANCE_NOTE);
  });

  it("gives the same tip all day and never invents a product", () => {
    expect(tipFor("2026-12-10")).toBe(tipFor("2026-12-10"));
    expect(`${tipFor("2026-12-11").body}${tipFor("2026-12-12").body}`).not.toMatch(/\b(buy|invest in|ISA|fund|shares)\b/i);
  });
});


describe("household planner", () => {
  const family: Household = { adults: 2, children: 2, housingKind: "mortgage", housingPence: 95_000, takeHomePence: 380_000, bills: [{ name: "Council tax", pence: 16_000 }, { name: "Energy", pence: 15_000 }] };
  const total = (p: ReturnType<typeof planHousehold>) => p.pockets.reduce((s, k) => s + k.capPence, 0) + p.savingsPence;

  it("gives every pound of take-home pay a job", () => {
    const plan = planHousehold(family);
    expect(plan.shortfallPence).toBe(0);
    expect(total(plan)).toBe(family.takeHomePence);
    expect(plan.savingsPence).toBe(Math.floor(family.takeHomePence * 0.2));
  });

  it("puts housing and bills in one pocket and adds children only when there are some", () => {
    const plan = planHousehold(family);
    expect(plan.pockets.find((p) => p.templateKey === "bills")!.capPence).toBe(95_000 + 16_000 + 15_000);
    expect(plan.pockets.some((p) => p.templateKey === "children")).toBe(true);
    expect(planHousehold({ ...family, children: 0 }).pockets.some((p) => p.templateKey === "children")).toBe(false);
  });

  it("scales groceries with the household", () => {
    const g = (h: Household) => planHousehold(h).pockets.find((p) => p.templateKey === "groceries")!.capPence;
    expect(g(family)).toBeGreaterThan(g({ ...family, adults: 1, children: 0 }));
  });

  it("says so when bills eat the pay, and never invents money", () => {
    const plan = planHousehold({ ...family, takeHomePence: 100_000 });
    expect(plan.savingsPence).toBe(0);
    expect(plan.shortfallPence).toBeGreaterThan(0);
    expect(plan.notes.join(" ")).toContain("MoneyHelper");
  });

  it("trims the basics, and sets nothing aside, when only a little is left after bills", () => {
    const plan = planHousehold({ ...family, takeHomePence: 200_000 });
    expect(plan.savingsPence).toBe(0);
    expect(total(plan)).toBe(200_000);
  });

  it("shares a payment with savings first and exactly", () => {
    const plan = planHousehold(family);
    const share = shareIncome(123_457, plan);
    expect(share.savingsPence + share.shares.reduce((s, k) => s + k.pence, 0)).toBe(123_457);
    expect(share.savingsPence).toBeGreaterThan(0);
  });

  it("describes the plan with the guidance note and no product advice", () => {
    const text = describePlan(planHousehold(family));
    expect(text).toContain(GUIDANCE_NOTE);
    expect(text).not.toMatch(/\b(invest|ISA|pension)\b/i);
  });
});

describe("weekly budgets: periods that start mid-week", () => {
  it("counts the weeks from the Monday of the first week", () => {
    // 2026-08-01 is a Saturday: the 31-day period spans six Monday-to-Sunday weeks
    const period = { start: "2026-08-01", end: "2026-08-31" };
    const first = weekly([], "g", 60000, period, "2026-08-01")!;
    expect(first.allowancePence).toBe(Math.floor(60000 / 6));
    expect(first.end).toBe("2026-08-02");
  });
});
