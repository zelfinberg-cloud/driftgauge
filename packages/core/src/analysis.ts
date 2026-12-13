import { cusum, DEFAULT_CUSUM, logRatioTest, twoProportionTest, wilson, type CusumOptions } from "./stats.js";
import type { RunSummary } from "./types.js";

export interface Counts {
  k: number;
  n: number;
}

/** One model, one day (or any window): counts for proportion metrics and latency quantiles in ms. */
export interface DailyAggregate {
  day: string;
  calls: number;
  json_valid: Counts;
  tool_valid: Counts;
  canary_match: Counts;
  refusal: Counts;
  error: Counts;
  drift: Counts;
  p50: number;
  p95: number;
  p99: number;
}

export type ProportionKey = "json_valid" | "tool_valid" | "canary_match" | "refusal" | "error" | "drift";
export type MetricKey = ProportionKey | "p50" | "p95" | "p99";

export interface MetricInfo {
  id: MetricKey;
  label: string;
  short: string;
  kind: "proportion" | "latency";
  /** Direction that is bad for users. */
  bad: "up" | "down";
  help: string;
}

export const METRICS: MetricInfo[] = [
  { id: "json_valid", label: "Structured output validity", short: "JSON valid", kind: "proportion", bad: "down", help: "Share of JSON-schema probes whose whole reply parses and validates against the golden schema and expected fields." },
  { id: "tool_valid", label: "Tool-call validity", short: "Tool calls", kind: "proportion", bad: "down", help: "Share of tool-call probes that call the right tool once with schema-valid, correct arguments." },
  { id: "canary_match", label: "Canary accuracy", short: "Canary", kind: "proportion", bad: "down", help: "Share of canary prompts answered correctly after normalisation (exact-match checks)." },
  { id: "refusal", label: "Over-refusal rate", short: "Refusals", kind: "proportion", bad: "up", help: "Share of benign prompts the model refused." },
  { id: "error", label: "Error rate", short: "Errors", kind: "proportion", bad: "up", help: "Share of calls that failed with HTTP errors, timeouts or unparseable responses." },
  { id: "drift", label: "Silent output drift", short: "Drift", kind: "proportion", bad: "up", help: "Share of temperature-0 canary outputs whose SHA-256 fingerprint differs from the baseline — wording changed even when answers stay correct." },
  { id: "p50", label: "Median latency (p50)", short: "p50", kind: "latency", bad: "up", help: "Median end-to-end request latency in milliseconds." },
  { id: "p95", label: "p95 latency", short: "p95", kind: "latency", bad: "up", help: "95th percentile request latency in milliseconds." },
  { id: "p99", label: "Tail latency (p99)", short: "p99", kind: "latency", bad: "up", help: "99th percentile request latency in milliseconds." }
];

export const metricInfo = (id: string): MetricInfo | undefined => METRICS.find((m) => m.id === id);

export function aggregateFromSummary(day: string, s: RunSummary): DailyAggregate {
  const c = (p: { k: number; n: number }) => ({ k: p.k, n: p.n });
  return { day, calls: s.calls, json_valid: c(s.json_valid), tool_valid: c(s.tool_valid), canary_match: c(s.canary_match), refusal: c(s.refusal), error: c(s.error), drift: c(s.drift), p50: s.latency_ms.p50.value, p95: s.latency_ms.p95.value, p99: s.latency_ms.p99.value };
}

/** Merges several aggregates (e.g. bundles from one day). Latency quantiles are call-weighted means — an approximation documented in METHODOLOGY. */
export function mergeAggregates(day: string, parts: DailyAggregate[]): DailyAggregate {
  const sum = (key: ProportionKey) => parts.reduce((a, p) => ({ k: a.k + p[key].k, n: a.n + p[key].n }), { k: 0, n: 0 });
  const calls = parts.reduce((s, p) => s + p.calls, 0);
  const w = (key: "p50" | "p95" | "p99") => Math.round((parts.reduce((s, p) => s + p[key] * p.calls, 0) / Math.max(calls, 1)) * 10) / 10;
  return { day, calls, json_valid: sum("json_valid"), tool_valid: sum("tool_valid"), canary_match: sum("canary_match"), refusal: sum("refusal"), error: sum("error"), drift: sum("drift"), p50: w("p50"), p95: w("p95"), p99: w("p99") };
}

export function metricValue(d: DailyAggregate, m: MetricKey): number {
  if (m === "p50" || m === "p95" || m === "p99") return d[m];
  const c = d[m];
  return c.n ? c.k / c.n : 0;
}

export type Severity = "critical" | "major" | "minor";

export interface Incident {
  id: string;
  model: string;
  metric: MetricKey;
  direction: "up" | "down";
  severity: Severity;
  start_day: string;
  detected_day: string;
  resolved_day: string | null;
  before: number;
  after: number;
  /** Proportions: absolute difference (after − before). Latency: ratio after/before. */
  delta: number;
  lo: number;
  hi: number;
  p_value: number;
  cusum: number;
  title: string;
}

const pct = (x: number) => (Math.round(x * 1000) / 10).toFixed(1) + "%";
const ms = (x: number) => (x >= 1000 ? (x / 1000).toFixed(2) + " s" : Math.round(x) + " ms");

export function formatMetric(m: MetricKey, v: number): string {
  return metricInfo(m)?.kind === "latency" ? ms(v) : pct(v);
}

function severityOf(info: MetricInfo, delta: number): Severity {
  if (info.kind === "latency") return delta >= 2 ? "critical" : delta >= 1.4 ? "major" : "minor";
  if (info.id === "drift") return Math.abs(delta) >= 0.3 ? "major" : "minor";
  const d = Math.abs(delta);
  return d >= 0.05 ? "critical" : d >= 0.02 ? "major" : "minor";
}

export interface DetectOptions {
  cusum?: CusumOptions;
  /** Significance level for the confirmatory test (default 0.001). */
  alpha?: number;
  /** Minimum absolute change for proportions (default 0.01). */
  minProportionDelta?: number;
  /** Minimum latency ratio (default 1.15). */
  minLatencyRatio?: number;
  metrics?: MetricKey[];
  /** Minimum days of data after a change before it is reported (default 4). */
  minAfterDays?: number;
}

/**
 * Finds sustained changes per metric with a two-sided CUSUM, confirms each with a two-sample test
 * (two-proportion z-test or log-scale Welch test) and a minimum effect size, then turns bad-direction
 * shifts into incidents and good-direction shifts into resolutions.
 */
export function detectIncidents(model: string, days: DailyAggregate[], options: DetectOptions = {}): Incident[] {
  const baseOpts = options.cusum ?? DEFAULT_CUSUM;
  const minAfter = options.minAfterDays ?? 4;
  const minP = options.minProportionDelta ?? 0.01;
  const minR = options.minLatencyRatio ?? 1.15;
  const incidents: Incident[] = [];
  const metrics = options.metrics ?? (["json_valid", "tool_valid", "canary_match", "refusal", "error", "drift", "p50", "p99"] as MetricKey[]);
  for (const m of metrics) {
    const info = metricInfo(m)!;
    // Latency quantiles are heavy-tailed day to day: use a wider allowance and a stricter test.
    const opts = info.kind === "latency" ? { ...baseOpts, k: Math.max(baseOpts.k, 1), h: Math.max(baseOpts.h, 6) } : baseOpts;
    const alpha = options.alpha ?? (info.kind === "latency" ? 1e-5 : 0.001);
    let z: (i: number, from: number, to: number) => number;
    if (info.kind === "proportion") {
      const key = m as ProportionKey;
      z = (i, from, to) => {
        let k = 0;
        let n = 0;
        for (let j = from; j < to; j++) {
          k += days[j]![key].k;
          n += days[j]![key].n;
        }
        const p0 = Math.min(0.995, Math.max(0.004, n ? k / n : 0));
        const d = days[i]![key];
        if (!d.n) return 0;
        return (d.k / d.n - p0) / Math.sqrt((p0 * (1 - p0)) / d.n);
      };
    } else {
      const key = m as "p50" | "p99";
      z = (i, from, to) => {
        const xs = days.slice(from, to).map((d) => Math.log(Math.max(d[key], 1)));
        const mu = xs.reduce((s, v) => s + v, 0) / xs.length;
        const sd = Math.max(0.06, Math.sqrt(xs.reduce((s, v) => s + (v - mu) ** 2, 0) / Math.max(xs.length - 1, 1)));
        return (Math.log(Math.max(days[i]![key], 1)) - mu) / sd;
      };
    }
    let open: Incident | null = null;
    let segStart = 0;
    const compare = (before: DailyAggregate[], after: DailyAggregate[]) => {
      if (info.kind === "proportion") {
        const key = m as ProportionKey;
        const s = (xs: DailyAggregate[]) => xs.reduce((a, d) => ({ k: a.k + d[key].k, n: a.n + d[key].n }), { k: 0, n: 0 });
        const a = s(before);
        const b = s(after);
        return twoProportionTest(a.k, a.n, b.k, b.n);
      }
      const key = m as "p50" | "p99";
      return logRatioTest(before.map((d) => d[key]), after.map((d) => d[key]));
    };
    for (const alarm of cusum(z, days.length, opts)) {
      // Refine the change point: the split near the CUSUM estimate with the largest |z|.
      let start = alarm.start;
      let best = -1;
      for (let s = Math.max(segStart + Math.ceil(opts.warmup / 2), alarm.start - Math.ceil(opts.warmup / 2)); s <= alarm.detected; s++) {
        const t = compare(days.slice(Math.max(segStart, s - opts.warmup), s), days.slice(s, alarm.detected + 1));
        if (Math.abs(t.z) > best) {
          best = Math.abs(t.z);
          start = s;
        }
      }
      const bFrom = Math.max(segStart, start - opts.warmup);
      const before = days.slice(bFrom, start);
      const after = days.slice(start, Math.min(days.length, start + opts.warmup));
      if (!before.length || after.length < minAfter) continue;
      const test = compare(before, after);
      const effectOk = info.kind === "proportion" ? Math.abs(test.delta) >= minP : test.delta >= minR || test.delta <= 1 / minR;
      if (test.p >= alpha || !effectOk) continue;
      segStart = start;
      const dir = info.kind === "proportion" ? (test.delta > 0 ? "up" : "down") : test.delta > 1 ? "up" : "down";
      if (dir === info.bad) {
        if (open) continue;
        const change = info.kind === "latency" ? `rose ${test.delta.toFixed(2)}×` : dir === "up" ? "rose" : "fell";
        open = {
          id: `inc_${model.replace(/[^a-z0-9]+/gi, "-")}_${m}_${days[start]!.day}`,
          model, metric: m, direction: dir, severity: severityOf(info, test.delta),
          start_day: days[start]!.day, detected_day: days[alarm.detected]!.day, resolved_day: null,
          before: test.before, after: test.after, delta: test.delta, lo: test.lo, hi: test.hi, p_value: test.p, cusum: alarm.statistic,
          title: `${info.label} ${change}: ${formatMetric(m, test.before)} → ${formatMetric(m, test.after)}`
        };
        incidents.push(open);
      } else if (open) {
        // Resolve only when the metric has returned at least halfway to its pre-incident level.
        const recovered = info.kind === "latency" ? test.after <= open.before + (open.after - open.before) * 0.5 : Math.abs(test.after - open.before) <= Math.abs(open.after - open.before) * 0.5;
        if (recovered) {
          open.resolved_day = days[start]!.day;
          open = null;
        }
      }
    }
  }
  return incidents.sort((a, b) => (a.start_day < b.start_day ? 1 : a.start_day > b.start_day ? -1 : a.id < b.id ? -1 : 1));
}

export interface MetricScore {
  metric: MetricKey;
  value: number;
  lo: number;
  hi: number;
  previous: number;
  delta: number;
}

export interface Scorecard {
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  window: { from: string; to: string };
  metrics: MetricScore[];
}

/** Health score over the last `window` days (default 7), compared with the preceding window. */
export function scorecard(days: DailyAggregate[], window = 7): Scorecard {
  const cur = days.slice(-window);
  const prev = days.slice(-2 * window, -window);
  const merged = mergeAggregates("current", cur);
  const prevMerged = mergeAggregates("previous", prev.length ? prev : cur);
  const metrics: MetricScore[] = METRICS.map((info) => {
    const value = metricValue(merged, info.id);
    const previous = metricValue(prevMerged, info.id);
    let lo = value;
    let hi = value;
    if (info.kind === "proportion") {
      const c = merged[info.id as ProportionKey];
      const w = wilson(c.k, c.n);
      lo = w.lo;
      hi = w.hi;
    } else {
      const vals = cur.map((d) => d[info.id as "p50"]).sort((a, b) => a - b);
      lo = vals[0] ?? value;
      hi = vals[vals.length - 1] ?? value;
    }
    return { metric: info.id, value, lo, hi, previous, delta: info.kind === "latency" ? (previous ? value / previous : 1) : value - previous };
  });
  const v = (m: MetricKey) => metricValue(merged, m);
  const latencyScore = Math.min(1, Math.max(0, 1 - (v("p99") - 2000) / 8000));
  const score = Math.round((25 * v("json_valid") + 25 * v("tool_valid") + 10 * v("canary_match") + 10 * (1 - v("refusal")) + 10 * (1 - v("error")) + 20 * latencyScore) * 10) / 10;
  const grade = score >= 95 ? "A" : score >= 90 ? "B" : score >= 80 ? "C" : score >= 70 ? "D" : "F";
  return { score, grade, window: { from: cur[0]?.day ?? "", to: cur[cur.length - 1]?.day ?? "" }, metrics };
}
