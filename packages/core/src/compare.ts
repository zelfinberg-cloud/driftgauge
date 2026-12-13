import { aggregateFromSummary, detectIncidents, mergeAggregates, type DailyAggregate, type DetectOptions, type Incident, type MetricKey } from "./analysis.js";
import type { ResultBundle } from "./bundle.js";
import { twoProportionTest } from "./stats.js";
import type { RunSummary } from "./types.js";

export interface MetricComparison {
  metric: MetricKey;
  before: number;
  after: number;
  /** Proportions: after − before. Latency: after / before. */
  delta: number;
  lo: number;
  hi: number;
  p: number | null;
  regression: boolean;
}

export interface CompareOptions {
  alpha?: number;
  minDelta?: number;
  minLatencyRatio?: number;
}

/**
 * Two-run gate (used by the CLI `compare` command and the GitHub Action): proportion metrics use a
 * two-proportion z-test; p99 regresses only when the candidate's lower bound clears the baseline's
 * upper bound and the ratio exceeds minLatencyRatio.
 */
export function compareSummaries(base: RunSummary, cand: RunSummary, o: CompareOptions = {}): MetricComparison[] {
  const alpha = o.alpha ?? 0.01;
  const minDelta = o.minDelta ?? 0.02;
  const minRatio = o.minLatencyRatio ?? 1.5;
  const rows: MetricComparison[] = [];
  const props: [MetricKey, "down" | "up"][] = [["json_valid", "down"], ["tool_valid", "down"], ["canary_match", "down"], ["refusal", "up"], ["error", "up"], ["drift", "up"]];
  for (const [m, bad] of props) {
    const a = base[m as "json_valid"];
    const b = cand[m as "json_valid"];
    const t = twoProportionTest(a.k, a.n, b.k, b.n);
    const worse = bad === "down" ? t.delta < -minDelta : t.delta > minDelta;
    rows.push({ metric: m, before: t.before, after: t.after, delta: t.delta, lo: t.lo, hi: t.hi, p: t.p, regression: worse && t.p < alpha });
  }
  for (const m of ["p50", "p99"] as const) {
    const a = base.latency_ms[m];
    const b = cand.latency_ms[m];
    const ratio = a.value ? b.value / a.value : 1;
    rows.push({ metric: m, before: a.value, after: b.value, delta: Math.round(ratio * 1000) / 1000, lo: a.hi ? Math.round((b.lo / a.hi) * 1000) / 1000 : 1, hi: a.lo ? Math.round((b.hi / a.lo) * 1000) / 1000 : 1, p: null, regression: ratio >= minRatio && b.lo > a.hi });
  }
  return rows;
}

export interface BundleAnalysis {
  models: string[];
  days: Record<string, DailyAggregate[]>;
  incidents: Incident[];
}

/** Groups bundles by model and UTC day of completion, merges same-day runs and runs change detection. */
export function analyzeBundles(bundles: ResultBundle[], options: DetectOptions = {}): BundleAnalysis {
  const byModel = new Map<string, Map<string, DailyAggregate[]>>();
  for (const b of bundles) {
    const model = b.target.model;
    const day = b.finished_at.slice(0, 10);
    const m = byModel.get(model) ?? new Map<string, DailyAggregate[]>();
    m.set(day, [...(m.get(day) ?? []), aggregateFromSummary(day, b.summary)]);
    byModel.set(model, m);
  }
  const days: Record<string, DailyAggregate[]> = {};
  const incidents: Incident[] = [];
  for (const [model, m] of [...byModel.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    days[model] = [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, parts]) => mergeAggregates(day, parts));
    incidents.push(...detectIncidents(model, days[model]!, options));
  }
  return { models: Object.keys(days), days, incidents };
}
