import { describe, expect, it } from "vitest";
import { detectIncidents, mergeAggregates, scorecard, type DailyAggregate } from "../src/analysis.js";
import { DEMO_MODELS, demoDayLabel, generateDemoFleet } from "../src/demo.js";

const fleet = generateDemoFleet();

describe("change detection on the simulated fleet", () => {
  it("finds every scripted incident at its scripted day and nothing on the control model", () => {
    const expected: [string, string, number, number | null][] = [
      ["sim/atlas-large", "drift", 78, null],
      ["sim/atlas-large", "json_valid", 78, null],
      ["sim/atlas-mini", "p99", 95, null],
      ["sim/cobalt-pro", "refusal", 64, 101],
      ["sim/cobalt-swift", "tool_valid", 88, null],
      ["sim/meridian-pro", "p99", 70, null],
      ["sim/relay-auto", "error", 40, 47],
      ["sim/solace-medium", "drift", 83, null]
    ];
    expect(fleet.incidents).toHaveLength(expected.length);
    const dayIndex = (d: string) => Math.round((Date.parse(d) - Date.parse(demoDayLabel(0))) / 86_400_000);
    for (const [model, metric, start, resolved] of expected) {
      const inc = fleet.incidents.find((i) => i.model === model && i.metric === metric);
      expect(inc, model + " " + metric).toBeDefined();
      // Proportion shifts are located exactly; heavy-tailed p99 within one day.
      expect(Math.abs(dayIndex(inc!.start_day) - start)).toBeLessThanOrEqual(metric === "p99" ? 1 : 0);
      expect(inc!.resolved_day ? dayIndex(inc!.resolved_day) : null).toBe(resolved);
    }
    expect(fleet.incidents.filter((i) => i.model === "sim/meridian-flash")).toHaveLength(0);
  });
  it("attaches effect sizes, intervals and p-values", () => {
    const json = fleet.incidents.find((i) => i.metric === "json_valid")!;
    expect(json.severity).toBe("critical");
    expect(json.delta).toBeLessThan(-0.05);
    expect(json.hi).toBeLessThan(0);
    expect(json.p_value).toBeLessThan(1e-6);
    const p99 = fleet.incidents.find((i) => i.model === "sim/meridian-pro")!;
    expect(p99.delta).toBeGreaterThan(2);
    expect(p99.lo).toBeGreaterThan(1);
  });
  it("is deterministic", () => {
    expect(generateDemoFleet({ days: 30 })).toEqual(generateDemoFleet({ days: 30 }));
    expect(fleet.models).toHaveLength(DEMO_MODELS.length);
    expect(fleet.days["sim/atlas-large"]).toHaveLength(120);
  });
  it("stays quiet on stationary data", () => {
    const flat: DailyAggregate[] = Array.from({ length: 90 }, (_, i) => ({ day: "d" + i, calls: 100, json_valid: { k: 99 - (i % 3 === 0 ? 1 : 0), n: 100 }, tool_valid: { k: 99, n: 100 }, canary_match: { k: 100, n: 100 }, refusal: { k: i % 5 === 0 ? 1 : 0, n: 100 }, error: { k: 0, n: 100 }, drift: { k: 0, n: 100 }, p50: 500 + (i % 7) * 10, p95: 900, p99: 1500 + (i % 4) * 80 }));
    expect(detectIncidents("flat", flat)).toEqual([]);
  });
  it("scores and grades models", () => {
    const meridian = scorecard(fleet.days["sim/meridian-pro"]!);
    const flash = scorecard(fleet.days["sim/meridian-flash"]!);
    expect(flash.grade).toBe("A");
    expect(meridian.score).toBeLessThan(flash.score);
    const merged = mergeAggregates("x", fleet.days["sim/atlas-large"]!.slice(0, 2));
    expect(merged.calls).toBe(384);
  });
});
