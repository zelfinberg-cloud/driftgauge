import { describe, expect, it } from "vitest";
import { canonicalize } from "../src/crypto/jcs.js";
import { createSimulatedProvider } from "../src/providers/simulated.js";
import { goldenFingerprints, runSuite, summarize } from "../src/runner.js";
import { DEFAULT_SUITE, probeCounts, suiteDigest } from "../src/suite.js";

describe("runner", () => {
  it("suite has 24 probes in four families and a stable digest", () => {
    expect(probeCounts()).toEqual({ json_schema: 6, tool_call: 6, canary: 6, refusal: 6 });
    expect(suiteDigest()).toMatch(/^[0-9a-f]{64}$/);
    expect(suiteDigest()).toBe(suiteDigest(structuredClone(DEFAULT_SUITE)));
  });
  it("is deterministic for the simulated provider and independent of concurrency", async () => {
    const a = await runSuite({ provider: createSimulatedProvider({ seed: "t" }), model: "sim/x", repeat: 4, concurrency: 1 });
    const b = await runSuite({ provider: createSimulatedProvider({ seed: "t" }), model: "sim/x", repeat: 4, concurrency: 8 });
    expect(canonicalize(a)).toBe(canonicalize(b));
    expect(a.results).toHaveLength(96);
    expect(a.summary.calls).toBe(96);
  });
  it("measures injected degradation", async () => {
    const bad = await runSuite({ provider: createSimulatedProvider({ seed: "t", profile: { jsonFail: 0.6, refusal: 0.5, styleVersion: 2 } }), model: "sim/x", repeat: 20 });
    expect(bad.summary.json_valid.value).toBeLessThan(0.6);
    expect(bad.summary.refusal.value).toBeGreaterThan(0.3);
    expect(bad.summary.drift.value).toBeGreaterThan(0.3);
    expect(bad.summary.latency_ms.p99.value).toBeGreaterThan(bad.summary.latency_ms.p50.value);
  });
  it("summaries are pure functions of results", async () => {
    const r = await runSuite({ provider: createSimulatedProvider(), model: "sim/y", repeat: 3 });
    expect(canonicalize(summarize(r.results, goldenFingerprints()))).toBe(canonicalize(r.summary));
  });
  it("reports progress", async () => {
    let last = 0;
    await runSuite({ provider: createSimulatedProvider(), model: "sim/z", repeat: 1, onResult: (_r, done) => (last = done) });
    expect(last).toBe(24);
  });
});
