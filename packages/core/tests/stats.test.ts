import { describe, expect, it } from "vitest";
import { cusum, logRatioTest, normalCdf, quantile, quantileWithCI, twoProportionTest, wilson } from "../src/stats.js";

describe("stats", () => {
  it("wilson interval matches reference values", () => {
    const w = wilson(81, 263);
    expect(w.value).toBeCloseTo(0.307985, 5);
    expect(w.lo).toBeCloseTo(0.2553, 3);
    expect(w.hi).toBeCloseTo(0.3662, 3);
    expect(wilson(0, 10).lo).toBe(0);
    expect(wilson(0, 0)).toEqual({ k: 0, n: 0, value: 0, lo: 0, hi: 1 });
  });
  it("normal CDF", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 5);
    expect(normalCdf(-3)).toBeCloseTo(0.0013499, 5);
  });
  it("quantiles and order-statistic intervals", () => {
    const xs = Array.from({ length: 101 }, (_, i) => i);
    expect(quantile(xs, 0.5)).toBe(50);
    expect(quantile(xs, 0.99)).toBe(99);
    const q = quantileWithCI(xs.slice().reverse(), 0.5);
    expect(q.value).toBe(50);
    expect(q.lo).toBeLessThan(50);
    expect(q.hi).toBeGreaterThan(50);
  });
  it("two-proportion test", () => {
    const t = twoProportionTest(10, 1000, 60, 1000);
    expect(t.delta).toBeCloseTo(0.05, 6);
    expect(t.p).toBeLessThan(1e-6);
    expect(t.lo).toBeGreaterThan(0);
    expect(twoProportionTest(10, 1000, 11, 1000).p).toBeGreaterThan(0.5);
  });
  it("log-ratio test", () => {
    const t = logRatioTest([100, 110, 90, 105, 95], [200, 220, 180, 210, 190]);
    expect(t.delta).toBeCloseTo(2, 1);
    expect(t.p).toBeLessThan(0.001);
  });
  it("CUSUM finds a step change and its start", () => {
    const ys = Array.from({ length: 60 }, (_, i) => (i < 30 ? 0 : 2) + Math.sin(i * 1.7) * 0.3);
    const z = (i: number, from: number, to: number) => {
      const xs = ys.slice(from, to);
      const mu = xs.reduce((s, v) => s + v, 0) / xs.length;
      return (ys[i]! - mu) / 0.3;
    };
    const alarms = cusum(z, ys.length);
    expect(alarms[0]!.direction).toBe("up");
    expect(alarms[0]!.start).toBeGreaterThanOrEqual(29);
    expect(alarms[0]!.start).toBeLessThanOrEqual(31);
    const flat = cusum((i) => Math.sin(i) * 0.4, 80);
    expect(flat).toHaveLength(0);
  });
});
