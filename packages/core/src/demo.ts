import { aggregateFromSummary, detectIncidents, type DailyAggregate, type Incident } from "./analysis.js";
import { buildBundle, type ResultBundle } from "./bundle.js";
import { gradeResponse } from "./checks.js";
import { sha256Bytes } from "./crypto/hash.js";
import { keyPairFromSeed, type Ed25519KeyPair } from "./crypto/ed25519.js";
import { utf8Encode } from "./crypto/encoding.js";
import { DEFAULT_SIM_PROFILE, simulateCall, type SimProfile } from "./providers/simulated.js";
import { seededRandom } from "./rng.js";
import { goldenFingerprints, summarize } from "./runner.js";
import { DEFAULT_SUITE } from "./suite.js";
import type { ProbeResult } from "./types.js";

/**
 * SIMULATED DEMO FLEET. Model names are fictional ("sim/…") and every number is produced by the
 * deterministic simulated provider with scripted incidents. Nothing here is a real measurement of any vendor.
 */
export interface DemoModel {
  id: string;
  label: string;
  adapter: "openai" | "anthropic" | "gemini" | "mistral" | "openrouter";
  adapterLabel: string;
  description: string;
  base: Partial<SimProfile>;
  events: { day: number; patch: Partial<SimProfile> }[];
}

export const DEMO_END = "2026-12-13";
export const DEMO_DAYS = 120;
export const DEMO_REPEAT = 8;

export const DEMO_MODELS: DemoModel[] = [
  { id: "sim/atlas-large", label: "Atlas Large", adapter: "openai", adapterLabel: "OpenAI adapter", description: "Flagship general model. Scripted: silent update on day 78 breaks strict JSON replies and rewords canaries.", base: { latencyMedianMs: 780, jsonFail: 0.008 }, events: [{ day: 78, patch: { jsonFail: 0.1, styleVersion: 2 } }] },
  { id: "sim/atlas-mini", label: "Atlas Mini", adapter: "openai", adapterLabel: "OpenAI adapter", description: "Small, fast model. Scripted: tail-latency regression from day 95.", base: { latencyMedianMs: 410, tailProb: 0.015 }, events: [{ day: 95, patch: { tailProb: 0.07, tailMultiplier: 4.5 } }] },
  { id: "sim/cobalt-pro", label: "Cobalt Pro", adapter: "anthropic", adapterLabel: "Anthropic adapter", description: "Careful assistant model. Scripted: over-refusal shift on day 64, rolled back on day 101.", base: { latencyMedianMs: 940, refusal: 0.012 }, events: [{ day: 64, patch: { refusal: 0.14 } }, { day: 101, patch: { refusal: 0.012 } }] },
  { id: "sim/cobalt-swift", label: "Cobalt Swift", adapter: "anthropic", adapterLabel: "Anthropic adapter", description: "Low-latency model. Scripted: tool-call argument validity drops on day 88.", base: { latencyMedianMs: 530, toolFail: 0.006 }, events: [{ day: 88, patch: { toolFail: 0.085 } }] },
  { id: "sim/meridian-pro", label: "Meridian Pro", adapter: "gemini", adapterLabel: "Gemini adapter", description: "Long-context model. Scripted: p99 latency more than doubles from day 70 while p50 is unchanged.", base: { latencyMedianMs: 860, tailProb: 0.02 }, events: [{ day: 70, patch: { tailProb: 0.1, tailMultiplier: 5.5 } }] },
  { id: "sim/meridian-flash", label: "Meridian Flash", adapter: "gemini", adapterLabel: "Gemini adapter", description: "Control model. No scripted incidents — shows the false-alarm behaviour of the detector.", base: { latencyMedianMs: 360 }, events: [] },
  { id: "sim/solace-medium", label: "Solace Medium", adapter: "mistral", adapterLabel: "Mistral adapter", description: "Scripted: pure silent drift on day 83 — answers stay correct, wording changes.", base: { latencyMedianMs: 610 }, events: [{ day: 83, patch: { styleVersion: 2 } }] },
  { id: "sim/relay-auto", label: "Relay Auto", adapter: "openrouter", adapterLabel: "OpenRouter-compatible adapter", description: "Routed endpoint. Scripted: upstream error storm days 40–46, recovered.", base: { latencyMedianMs: 700, errorRate: 0.004 }, events: [{ day: 40, patch: { errorRate: 0.11 } }, { day: 47, patch: { errorRate: 0.004 } }] }
];

export function demoDayLabel(index: number, end = DEMO_END, days = DEMO_DAYS): string {
  const d = new Date(end + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - (days - 1 - index));
  return d.toISOString().slice(0, 10);
}

export function profileFor(model: DemoModel, day: number): SimProfile {
  let p: SimProfile = { ...DEFAULT_SIM_PROFILE, ...model.base };
  for (const e of [...model.events].sort((a, b) => a.day - b.day)) if (day >= e.day) p = { ...p, ...e.patch };
  // Small, deterministic day-to-day variation in median latency (±6%), like real fleets.
  const jitter = 1 + (seededRandom(`${model.id}|day|${day}`)() - 0.5) * 0.12;
  return { ...p, latencyMedianMs: p.latencyMedianMs * jitter };
}

export function simulateDay(model: DemoModel, day: number, repeat = DEMO_REPEAT): ProbeResult[] {
  const profile = profileFor(model, day);
  const seed = `demo|${demoDayLabel(day)}`;
  const out: ProbeResult[] = [];
  for (const probe of DEFAULT_SUITE.probes) {
    for (let rep = 0; rep < repeat; rep++) out.push(gradeResponse(probe, rep, simulateCall({ model: model.id, probe, rep, timeoutMs: 60_000 }, profile, seed)));
  }
  return out;
}

export interface DemoFleet {
  simulated: true;
  start: string;
  end: string;
  models: Omit<DemoModel, "base" | "events">[];
  days: Record<string, DailyAggregate[]>;
  incidents: Incident[];
}

/** Generates the full simulated fleet (deterministic; ~180k simulated calls, well under a second or two). */
export function generateDemoFleet(options: { days?: number; repeat?: number } = {}): DemoFleet {
  const n = options.days ?? DEMO_DAYS;
  const golden = goldenFingerprints();
  const days: Record<string, DailyAggregate[]> = {};
  const incidents: Incident[] = [];
  for (const m of DEMO_MODELS) {
    days[m.id] = Array.from({ length: n }, (_, i) => aggregateFromSummary(demoDayLabel(i, DEMO_END, n), summarize(simulateDay(m, i + (DEMO_DAYS - n), options.repeat), golden)));
    incidents.push(...detectIncidents(m.id, days[m.id]!));
  }
  incidents.sort((a, b) => (a.start_day < b.start_day ? 1 : a.start_day > b.start_day ? -1 : 0));
  return { simulated: true, start: demoDayLabel(0, DEMO_END, n), end: DEMO_END, models: DEMO_MODELS.map(({ base: _b, events: _e, ...rest }) => rest), days, incidents };
}

/** Public, intentionally non-secret demo signing key. Bundles signed with it prove nothing about real-world provenance. */
export function demoKeyPair(): Ed25519KeyPair {
  return keyPairFromSeed(sha256Bytes(utf8Encode("driftgauge demo key — public, never trust")));
}

/** A signed, simulated result bundle for one demo model and day index. */
export function demoBundle(modelId: string, day = DEMO_DAYS - 1): ResultBundle {
  const m = DEMO_MODELS.find((x) => x.id === modelId);
  if (!m) throw new Error("Unknown demo model " + modelId);
  const results = simulateDay(m, day);
  const golden = goldenFingerprints();
  const label = demoDayLabel(day);
  return buildBundle({ provider: "simulated", model: m.id, endpointHost: "simulated.local", simulated: true, startedAt: label + "T06:00:00.000Z", finishedAt: label + "T06:03:12.000Z", results, summary: summarize(results, golden), driftBaseline: golden }, demoKeyPair().privateKey);
}
