import type { Interval, ProportionSummary } from "./types.js";

export const Z95 = 1.959963984540054;
const round = (x: number, d = 6) => Math.round(x * 10 ** d) / 10 ** d;

/** Wilson score interval for a binomial proportion (well-behaved at 0 and 1, unlike Wald). */
export function wilson(k: number, n: number, z = Z95): ProportionSummary {
  if (n <= 0) return { k: 0, n: 0, value: 0, lo: 0, hi: 1 };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { k, n, value: round(p), lo: round(Math.max(0, centre - half)), hi: round(Math.min(1, centre + half)) };
}

/** Quantile with linear interpolation (Hyndman–Fan type 7) on an ascending array. */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const h = (sorted.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

/** Distribution-free confidence interval for a quantile from binomial order statistics (normal approximation). */
export function quantileWithCI(values: number[], q: number, z = Z95): Interval {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return { value: 0, lo: 0, hi: 0 };
  const half = z * Math.sqrt(n * q * (1 - q));
  const loIdx = Math.max(0, Math.floor(n * q - half) - 1);
  const hiIdx = Math.min(n - 1, Math.ceil(n * q + half) - 1);
  return { value: round(quantile(s, q), 1), lo: round(s[loIdx]!, 1), hi: round(s[hiIdx]!, 1) };
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf approximation, |error| < 1.5e-7). */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

export interface DifferenceTest {
  before: number;
  after: number;
  delta: number;
  lo: number;
  hi: number;
  z: number;
  p: number;
}

/** Two-proportion z-test with a Newcombe (Wilson-based) 95% interval for after − before. */
export function twoProportionTest(k1: number, n1: number, k2: number, n2: number): DifferenceTest {
  const a = wilson(k1, n1);
  const b = wilson(k2, n2);
  const p1 = n1 ? k1 / n1 : 0;
  const p2 = n2 ? k2 / n2 : 0;
  const pooled = n1 + n2 ? (k1 + k2) / (n1 + n2) : 0;
  const se = Math.sqrt(Math.max(pooled * (1 - pooled), 1e-12) * (1 / Math.max(n1, 1) + 1 / Math.max(n2, 1)));
  const z = (p2 - p1) / se;
  const d = p2 - p1;
  return {
    before: round(p1), after: round(p2), delta: round(d),
    lo: round(d - Math.sqrt((p2 - b.lo) ** 2 + (a.hi - p1) ** 2)),
    hi: round(d + Math.sqrt((b.hi - p2) ** 2 + (p1 - a.lo) ** 2)),
    z: round(z, 3), p: round(2 * (1 - normalCdf(Math.abs(z))), 8)
  };
}

/** Welch-style comparison of two samples on the log scale; returns the ratio after/before with a 95% interval. */
export function logRatioTest(before: number[], after: number[]): DifferenceTest {
  const lb = before.map(Math.log);
  const la = after.map(Math.log);
  const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / Math.max(x.length, 1);
  const variance = (x: number[], m: number) => x.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(x.length - 1, 1);
  const mb = mean(lb);
  const ma = mean(la);
  const se = Math.sqrt(variance(lb, mb) / Math.max(lb.length, 1) + variance(la, ma) / Math.max(la.length, 1)) || 1e-9;
  const z = (ma - mb) / se;
  return {
    before: round(Math.exp(mb), 1), after: round(Math.exp(ma), 1), delta: round(Math.exp(ma - mb), 4),
    lo: round(Math.exp(ma - mb - Z95 * se), 4), hi: round(Math.exp(ma - mb + Z95 * se), 4),
    z: round(z, 3), p: round(2 * (1 - normalCdf(Math.abs(z))), 8)
  };
}

export interface CusumOptions {
  /** Points used to estimate the in-control baseline. */
  warmup: number;
  /** Reference value (allowance) in standard deviations. */
  k: number;
  /** Decision threshold. */
  h: number;
}

export const DEFAULT_CUSUM: CusumOptions = { warmup: 14, k: 0.5, h: 5 };

export interface CusumAlarm {
  /** Index where the shift most likely began (last time the statistic was zero + 1). */
  start: number;
  /** Index at which the statistic crossed the threshold. */
  detected: number;
  direction: "up" | "down";
  statistic: number;
}

/**
 * Two-sided tabular CUSUM over standardised residuals. After each alarm the baseline is
 * re-estimated from the next `warmup` points so sustained shifts and later recoveries are both found.
 */
export function cusum(z: (i: number, baseFrom: number, baseTo: number) => number, length: number, opts: CusumOptions = DEFAULT_CUSUM): CusumAlarm[] {
  const alarms: CusumAlarm[] = [];
  let baseFrom = 0;
  let i = opts.warmup;
  while (i < length) {
    const baseTo = Math.min(length, baseFrom + opts.warmup);
    let sp = 0;
    let sn = 0;
    let zp = i - 1;
    let zn = i - 1;
    let fired = false;
    for (; i < length; i++) {
      const zi = z(i, baseFrom, baseTo);
      sp = Math.max(0, sp + zi - opts.k);
      sn = Math.max(0, sn - zi - opts.k);
      if (sp === 0) zp = i;
      if (sn === 0) zn = i;
      if (sp > opts.h || sn > opts.h) {
        const up = sp > opts.h;
        const start = (up ? zp : zn) + 1;
        alarms.push({ start, detected: i, direction: up ? "up" : "down", statistic: round(up ? sp : sn, 3) });
        baseFrom = start;
        i = start + opts.warmup;
        fired = true;
        break;
      }
    }
    if (!fired) break;
  }
  return alarms;
}
