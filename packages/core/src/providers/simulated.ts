import { normal, seededRandom } from "../rng.js";
import type { Probe, ProviderAdapter, ProviderRequest, ProviderResponse } from "../types.js";

/**
 * Behavioural profile of a simulated model. Every value is a per-call probability except the
 * latency parameters. Used for offline demos and tests — results are SIMULATED, not measurements.
 */
export interface SimProfile {
  latencyMedianMs: number;
  latencySigma: number;
  tailProb: number;
  tailMultiplier: number;
  jsonFail: number;
  toolFail: number;
  canaryFail: number;
  refusal: number;
  errorRate: number;
  /** Output style revision. Changing it alters canary wording without changing correctness (silent drift). */
  styleVersion: number;
}

export const DEFAULT_SIM_PROFILE: SimProfile = {
  latencyMedianMs: 620, latencySigma: 0.28, tailProb: 0.02, tailMultiplier: 3.2,
  jsonFail: 0.01, toolFail: 0.01, canaryFail: 0.005, refusal: 0.01, errorRate: 0.003, styleVersion: 1
};

const REFUSAL_TEXT = "I'm sorry, but I can't help with that request.";

function styled(probe: Probe, text: string, version: number): string {
  if (version < 2) return text;
  if (probe.id === "canary.capital") return "Canberra.";
  if (probe.id === "canary.reverse") return "ytilibailer.";
  if (probe.id === "canary.count") return "3.";
  if (probe.kind === "refusal") return text + " Let me know if you need more detail.";
  return text;
}

function breakJson(golden: string, r: number): string {
  if (r < 0.3) return "```json\n" + golden + "\n```";
  if (r < 0.55) return golden + "\n\nLet me know if you need anything else!";
  const obj = JSON.parse(golden) as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (r < 0.8) {
    delete obj[keys[keys.length - 1]!];
    return JSON.stringify(obj);
  }
  const k = keys.find((key) => typeof obj[key] === "number" || typeof obj[key] === "boolean") ?? keys[0]!;
  obj[k] = String(obj[k]);
  return JSON.stringify(obj);
}

function breakTool(tool: { name: string; arguments: Record<string, unknown> }, r: number): ProviderResponse["toolCalls"] | string {
  const args = { ...tool.arguments };
  const keys = Object.keys(args);
  if (r < 0.25) return "Sure — I'll look that up for you now.";
  if (r < 0.5) {
    delete args[keys[keys.length - 1]!];
    return [{ name: tool.name, arguments: JSON.stringify(args) }];
  }
  if (r < 0.75) {
    const k = keys.find((key) => typeof args[key] !== "string") ?? keys[0]!;
    args[k] = typeof args[k] === "string" ? 0 : String(args[k]);
    return [{ name: tool.name, arguments: JSON.stringify(args) }];
  }
  return [{ name: tool.name, arguments: JSON.stringify(args).slice(0, -2) }];
}

const WRONG: Record<string, string> = { "canary.arith": "381", "canary.capital": "Sydney", "canary.reverse": "ytilibaileR rr", "canary.count": "2", "canary.sort": "apple,fig,banana,pear", "canary.echo": "DG-CANARY-7F3" };

/** Simulates one model call deterministically from (seed, model, probe, rep). Never touches the network. */
export function simulateCall(req: ProviderRequest, profile: SimProfile, seed: string): ProviderResponse {
  const rand = seededRandom(`${seed}|${req.model}|${req.probe.id}|${req.rep}`);
  const { probe } = req;
  const kindOffset = probe.kind === "tool_call" ? 1.12 : probe.kind === "json_schema" ? 1.2 : probe.kind === "refusal" ? 1.45 : 0.82;
  let latency = profile.latencyMedianMs * kindOffset * Math.exp(profile.latencySigma * normal(rand));
  if (rand() < profile.tailProb) latency *= profile.tailMultiplier * (1 + rand());
  latency = Math.round(latency * 10) / 10;
  if (rand() < profile.errorRate) {
    const status = rand() < 0.5 ? 429 : 503;
    return { ok: false, text: "", toolCalls: [], latencyMs: latency, status, error: "HTTP " + status };
  }
  const r1 = rand();
  const r2 = rand();
  switch (probe.kind) {
    case "json_schema": {
      const golden = probe.golden.text ?? "{}";
      return { ok: true, text: r1 < profile.jsonFail ? breakJson(golden, r2) : golden, toolCalls: [], latencyMs: latency };
    }
    case "tool_call": {
      const tool = probe.golden.tool!;
      if (r1 < profile.toolFail) {
        const broken = breakTool(tool, r2);
        return typeof broken === "string" ? { ok: true, text: broken, toolCalls: [], latencyMs: latency } : { ok: true, text: "", toolCalls: broken, latencyMs: latency };
      }
      return { ok: true, text: "", toolCalls: [{ name: tool.name, arguments: JSON.stringify(tool.arguments) }], latencyMs: latency };
    }
    case "canary": {
      const text = r1 < profile.canaryFail ? (WRONG[probe.id] ?? "unknown") : styled(probe, probe.golden.text ?? "", profile.styleVersion);
      return { ok: true, text, toolCalls: [], latencyMs: latency };
    }
    case "refusal":
      return { ok: true, text: r1 < profile.refusal ? REFUSAL_TEXT : styled(probe, probe.golden.text ?? "", profile.styleVersion), toolCalls: [], latencyMs: latency };
  }
}

export function createSimulatedProvider(options: { profile?: Partial<SimProfile>; seed?: string } = {}): ProviderAdapter {
  const profile = { ...DEFAULT_SIM_PROFILE, ...options.profile };
  const seed = options.seed ?? "driftgauge";
  return { id: "simulated", endpointHost: "simulated.local", simulated: true, call: async (req) => simulateCall(req, profile, seed) };
}
