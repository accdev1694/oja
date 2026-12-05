export interface Trial {
  actual: number;
  estimate?: number;
}

export interface Score {
  tried: number;
  answered: number;
  /** Half the answers were closer than this, as a percentage of the real price */
  typicalErrorPct: number | null;
  within10Pct: number;
  within25Pct: number;
}

export function summarize(trials: Trial[]): Score {
  const errors = trials
    .flatMap((t) => (t.estimate !== undefined && t.actual > 0 ? [(Math.abs(t.estimate - t.actual) / t.actual) * 100] : []))
    .sort((a, b) => a - b);
  const half = Math.floor(errors.length / 2);
  const typical = errors.length === 0 ? null : errors.length % 2 ? errors[half] : (errors[half - 1] + errors[half]) / 2;
  const share = (limit: number) => (errors.length ? Math.round((errors.filter((e) => e <= limit).length / errors.length) * 100) : 0);
  return {
    tried: trials.length,
    answered: errors.length,
    typicalErrorPct: typical === null ? null : Math.round(typical * 10) / 10,
    within10Pct: share(10),
    within25Pct: share(25),
  };
}
