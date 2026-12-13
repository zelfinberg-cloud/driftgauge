import type { JsonSchema } from "./schema.js";

export type ProbeKind = "json_schema" | "tool_call" | "canary" | "refusal";

/** Metrics tracked per model. Proportion metrics carry k successes ("events") out of n trials. */
export type ProportionMetric = "json_valid" | "tool_valid" | "canary_match" | "refusal" | "error" | "drift";
export type LatencyMetric = "p50" | "p95" | "p99";
export type Metric = ProportionMetric | LatencyMetric;

export interface ToolSpec {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface Probe {
  id: string;
  kind: ProbeKind;
  title: string;
  system?: string;
  prompt: string;
  /** json_schema probes: the schema the reply must satisfy. */
  schema?: JsonSchema;
  /** json_schema probes: exact field values that must match (dot paths). */
  expectFields?: Record<string, string | number | boolean>;
  /** tool_call probes. */
  tools?: ToolSpec[];
  expectTool?: string;
  expectArgs?: Record<string, string | number | boolean>;
  /** canary probes: acceptable answers after normalisation. */
  accept?: string[];
  /** Golden reply used by the simulated provider (and in docs). */
  golden: { text?: string; tool?: { name: string; arguments: Record<string, unknown> } };
}

export interface Suite {
  id: string;
  version: string;
  probes: Probe[];
}

export interface ProviderRequest {
  model: string;
  probe: Probe;
  /** 0-based repetition index; adapters must not use it to alter the prompt. */
  rep: number;
  timeoutMs: number;
}

export interface ToolCall {
  name: string;
  arguments: unknown;
}

export interface ProviderResponse {
  ok: boolean;
  text: string;
  toolCalls: ToolCall[];
  latencyMs: number;
  status?: number;
  error?: string;
}

export interface ProviderAdapter {
  id: string;
  /** Hostname only (never a key or full URL with secrets) — recorded in bundles. */
  endpointHost: string;
  simulated: boolean;
  call(req: ProviderRequest): Promise<ProviderResponse>;
}

export interface ProbeResult {
  probe_id: string;
  kind: ProbeKind;
  rep: number;
  pass: boolean;
  refused: boolean;
  error: boolean;
  failure: string | null;
  latency_ms: number;
  /** SHA-256 of the normalised output, used for silent-drift fingerprinting. */
  output_sha256: string;
}

export interface Interval {
  value: number;
  lo: number;
  hi: number;
}

export interface ProportionSummary extends Interval {
  k: number;
  n: number;
}

export interface RunSummary {
  calls: number;
  json_valid: ProportionSummary;
  tool_valid: ProportionSummary;
  canary_match: ProportionSummary;
  refusal: ProportionSummary;
  error: ProportionSummary;
  /** Canary outputs whose fingerprint differs from the drift baseline (silent output change). */
  drift: ProportionSummary;
  latency_ms: { p50: Interval; p95: Interval; p99: Interval; mean: number };
  /** Output fingerprints per canary probe (most common hash), for cross-run drift comparison. */
  fingerprints: Record<string, string>;
}
