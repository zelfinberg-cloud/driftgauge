import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildBundle, compareSummaries, createProvider, generateKeyPair, metricInfo, formatMetric, PROVIDERS, runSuite, type FetchLike, type ResultBundle } from "@driftgauge/core";

export interface ActionEnv {
  get(name: string): string;
  env: Record<string, string | undefined>;
  fetch?: FetchLike;
  now?: () => Date;
}

/** Reads an action input the way the runner exposes it: INPUT_<NAME> with spaces → underscores, upper-cased. */
export function inputFrom(env: Record<string, string | undefined>) {
  return (name: string) => (env["INPUT_" + name.replace(/ /g, "_").toUpperCase()] ?? "").trim();
}

function setOutput(env: Record<string, string | undefined>, name: string, value: string) {
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${name}<<__DG__\n${value}\n__DG__\n`);
}

export interface ActionResult {
  exitCode: number;
  bundle: ResultBundle;
  regressions: string[];
  summaryMarkdown: string;
}

export async function runAction(a: ActionEnv): Promise<ActionResult> {
  const providerId = a.get("provider") || "simulated";
  const model = a.get("model");
  if (!model) throw new Error("Input 'model' is required.");
  const env = { ...a.env };
  const apiKey = a.get("api-key");
  const envName = (PROVIDERS as Record<string, { env: string | null }>)[providerId]?.env;
  if (apiKey && envName) env[envName] = apiKey;
  const provider = createProvider(providerId, { env, baseUrl: a.get("base-url") || undefined, fetch: a.fetch });
  const baselinePath = a.get("baseline");
  let baseline: ResultBundle | undefined;
  if (baselinePath) {
    try {
      baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as ResultBundle;
    } catch {
      baseline = undefined;
    }
  }
  const now = a.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const run = await runSuite({ provider, model, repeat: Number(a.get("repeat") || 5), concurrency: Number(a.get("concurrency") || 4), driftBaseline: baseline && Object.keys(baseline.summary.fingerprints ?? {}).length ? baseline.summary.fingerprints : undefined });
  const privateKey = a.get("signing-key") || generateKeyPair().privateKey;
  const bundle = buildBundle({ provider: provider.id, model, endpointHost: provider.endpointHost, simulated: provider.simulated, startedAt, finishedAt: now().toISOString(), ...run }, privateKey);
  const out = a.get("out") || "driftgauge-bundle.json";
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(bundle, null, 2) + "\n");
  const rows = baseline ? compareSummaries(baseline.summary, bundle.summary) : [];
  const regressions = rows.filter((r) => r.regression).map((r) => r.metric);
  const s = bundle.summary;
  const pct = (v: number) => (v * 100).toFixed(1) + "%";
  const lines = [
    `## DriftGauge · ${provider.id}/${model}${bundle.simulated ? " (simulated)" : ""}`,
    "",
    "| Metric | Value | 95% CI | n |",
    "|---|---|---|---|",
    ...(["json_valid", "tool_valid", "canary_match", "refusal", "error", "drift"] as const).map((k) => `| ${metricInfo(k)!.label} | ${pct(s[k].value)} | ${pct(s[k].lo)} – ${pct(s[k].hi)} | ${s[k].n} |`),
    `| Latency p50 / p95 / p99 | ${Math.round(s.latency_ms.p50.value)} / ${Math.round(s.latency_ms.p95.value)} / ${Math.round(s.latency_ms.p99.value)} ms | | ${s.calls} |`,
    ""
  ];
  if (baseline) {
    lines.push(regressions.length ? `**Regressed vs baseline:** ${regressions.map((m) => metricInfo(m)!.label).join(", ")}` : "No significant regression versus the baseline.", "");
    lines.push("| Metric | Baseline | Now | Status |", "|---|---|---|---|", ...rows.map((r) => `| ${metricInfo(r.metric)!.label} | ${formatMetric(r.metric, r.before)} | ${formatMetric(r.metric, r.after)} | ${r.regression ? "❌ regressed" : "✅"} |`), "");
  } else lines.push("_No baseline supplied — this run becomes your baseline._", "");
  lines.push(`Bundle \`${bundle.bundle_id}\` · signer \`${bundle.signer.key_id}\` · verify with \`npx @driftgauge/cli verify ${out}\``);
  const summaryMarkdown = lines.join("\n");
  if (a.env.GITHUB_STEP_SUMMARY) appendFileSync(a.env.GITHUB_STEP_SUMMARY, summaryMarkdown + "\n");
  setOutput(a.env, "bundle-path", out);
  setOutput(a.env, "bundle-id", bundle.bundle_id);
  setOutput(a.env, "regressions", regressions.join(","));
  setOutput(a.env, "json-valid", String(s.json_valid.value));
  setOutput(a.env, "p99-ms", String(s.latency_ms.p99.value));
  const fail = (a.get("fail-on-regression") || "true") !== "false" && regressions.length > 0;
  return { exitCode: fail ? 1 : 0, bundle, regressions, summaryMarkdown };
}
