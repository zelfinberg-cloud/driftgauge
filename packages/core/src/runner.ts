import { gradeResponse } from "./checks.js";
import { sha256Hex } from "./crypto/hash.js";
import { quantileWithCI, wilson } from "./stats.js";
import { DEFAULT_SUITE } from "./suite.js";
import type { ProbeResult, ProviderAdapter, RunSummary, Suite } from "./types.js";

export interface RunOptions {
  provider: ProviderAdapter;
  model: string;
  suite?: Suite;
  /** Repetitions of every probe (default 5). */
  repeat?: number;
  /** Maximum in-flight requests (default 4). */
  concurrency?: number;
  timeoutMs?: number;
  /** Canary fingerprints to compare against; defaults to the suite's golden answers. */
  driftBaseline?: Record<string, string>;
  onResult?: (r: ProbeResult, done: number, total: number) => void;
}

export interface RunOutput {
  results: ProbeResult[];
  summary: RunSummary;
  driftBaseline: Record<string, string>;
}

/** Fingerprints of the golden canary answers — the default drift reference. */
export function goldenFingerprints(suite: Suite = DEFAULT_SUITE): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of suite.probes) if (p.kind === "canary") out[p.id] = sha256Hex((p.golden.text ?? "").trim());
  return out;
}

/** Aggregates per-call results. Pure: the same results always give byte-identical summaries. */
export function summarize(results: ProbeResult[], driftBaseline: Record<string, string>): RunSummary {
  const count = (pred: (r: ProbeResult) => boolean, of: (r: ProbeResult) => boolean) => {
    const pool = results.filter(of);
    return wilson(pool.filter(pred).length, pool.length);
  };
  const answered = (r: ProbeResult) => !r.error;
  const latencies = results.filter(answered).map((r) => r.latency_ms);
  const canaries = results.filter((r) => r.kind === "canary" && !r.error);
  const modes: Record<string, string> = {};
  const byProbe = new Map<string, Map<string, number>>();
  for (const r of canaries) {
    const m = byProbe.get(r.probe_id) ?? new Map<string, number>();
    m.set(r.output_sha256, (m.get(r.output_sha256) ?? 0) + 1);
    byProbe.set(r.probe_id, m);
  }
  for (const [id, m] of [...byProbe.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    modes[id] = [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
  }
  return {
    calls: results.length,
    json_valid: count((r) => r.pass, (r) => r.kind === "json_schema" && answered(r)),
    tool_valid: count((r) => r.pass, (r) => r.kind === "tool_call" && answered(r)),
    canary_match: count((r) => r.pass, (r) => r.kind === "canary" && answered(r)),
    refusal: count((r) => r.refused, (r) => r.kind === "refusal" && answered(r)),
    error: count((r) => r.error, () => true),
    drift: wilson(canaries.filter((r) => driftBaseline[r.probe_id] !== undefined && driftBaseline[r.probe_id] !== r.output_sha256).length, canaries.filter((r) => driftBaseline[r.probe_id] !== undefined).length),
    latency_ms: {
      p50: quantileWithCI(latencies, 0.5),
      p95: quantileWithCI(latencies, 0.95),
      p99: quantileWithCI(latencies, 0.99),
      mean: latencies.length ? Math.round((latencies.reduce((s, v) => s + v, 0) / latencies.length) * 10) / 10 : 0
    },
    fingerprints: modes
  };
}

/** Runs every probe `repeat` times against one model with bounded concurrency. Result order is deterministic. */
export async function runSuite(opts: RunOptions): Promise<RunOutput> {
  const suite = opts.suite ?? DEFAULT_SUITE;
  const repeat = Math.max(1, Math.min(100, opts.repeat ?? 5));
  const concurrency = Math.max(1, Math.min(32, opts.concurrency ?? 4));
  const jobs = suite.probes.flatMap((probe) => Array.from({ length: repeat }, (_, rep) => ({ probe, rep })));
  const results: ProbeResult[] = new Array(jobs.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const idx = next++;
      const { probe, rep } = jobs[idx]!;
      const res = await opts.provider.call({ model: opts.model, probe, rep, timeoutMs: opts.timeoutMs ?? 60_000 });
      results[idx] = gradeResponse(probe, rep, res);
      opts.onResult?.(results[idx]!, ++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  const driftBaseline = opts.driftBaseline ?? goldenFingerprints(suite);
  return { results, summary: summarize(results, driftBaseline), driftBaseline };
}
