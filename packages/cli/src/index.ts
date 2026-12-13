#!/usr/bin/env node
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  analyzeBundles, buildBundle, compareSummaries, createProvider, DEFAULT_SUITE, demoBundle, DEMO_MODELS, DgError, formatMetric,
  generateDemoFleet, generateKeyPair, keyId, metricInfo, PROVIDERS, publicKeyFromPrivate, renderReportHtml, runSuite,
  suiteDigest, verifyBundle, windowReport, type ResultBundle
} from "@driftgauge/core";

export const EXIT = { OK: 0, REGRESSION: 1, USAGE: 2, CONFIG: 3 } as const;

const HELP = `driftgauge — production LLM reliability & silent-degradation probes

Usage
  driftgauge run --provider <id> --model <name> [--repeat 5] [--concurrency 4] [--out bundle.json]
                 [--base-url URL] [--key .driftgauge/key.json] [--baseline prev.bundle.json] [--timeout 60000]
  driftgauge verify <bundle.json...> [--trust dg1_...,dg1_...] [--json]
  driftgauge compare <baseline.json> <candidate.json> [--alpha 0.01] [--json]
  driftgauge analyze <dir|bundle.json...> [--fail-on critical|major|minor|none] [--json]
  driftgauge report (--demo | <dir|bundle.json...>) [--out report.html] [--title T] [--from YYYY-MM-DD] [--to YYYY-MM-DD]
  driftgauge suite [--json]
  driftgauge keygen [--out .driftgauge/key.json]
  driftgauge demo [--out examples/demo]

Providers: ${Object.keys(PROVIDERS).join(", ")}
Keys are read from the environment (OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, MISTRAL_API_KEY,
OPENROUTER_API_KEY, DRIFTGAUGE_API_KEY). The simulated provider needs no key and makes no network calls.

Exit codes: 0 ok · 1 regression or invalid bundle · 2 usage error · 3 provider/config error`;

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  env: Record<string, string | undefined>;
  cwd: string;
  now: () => Date;
}

const defaultIo: Io = { out: (s) => process.stdout.write(s + "\n"), err: (s) => process.stderr.write(s + "\n"), env: process.env, cwd: process.cwd(), now: () => new Date() };

class UsageError extends Error {}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function collectBundles(paths: string[], cwd: string): { path: string; bundle: ResultBundle }[] {
  const files: string[] = [];
  for (const p of paths) {
    const abs = resolve(cwd, p);
    if (!existsSync(abs)) throw new UsageError("Not found: " + p);
    if (statSync(abs).isDirectory()) {
      for (const f of readdirSync(abs).sort()) if (f.endsWith(".json")) files.push(join(abs, f));
    } else files.push(abs);
  }
  return files.flatMap((path) => {
    const v = readJson(path) as ResultBundle;
    return v && (v as { schema?: string }).schema === "driftgauge.bundle.v1" ? [{ path, bundle: v }] : [];
  });
}

function loadOrCreateKey(path: string, io: Io): { privateKey: string; publicKey: string; key_id: string } {
  if (existsSync(path)) {
    const k = readJson(path) as { privateKey: string };
    const publicKey = publicKeyFromPrivate(k.privateKey);
    return { privateKey: k.privateKey, publicKey, key_id: keyId(publicKey) };
  }
  const kp = generateKeyPair();
  const doc = { ...kp, key_id: keyId(kp.publicKey) };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(doc, null, 2) + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
  io.err(`Created signing key ${doc.key_id} at ${path} (keep it private; publish only the public key).`);
  return doc;
}

const pct = (v: number) => (v * 100).toFixed(1) + "%";
const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));

function summaryTable(b: ResultBundle): string {
  const s = b.summary;
  const row = (label: string, p: { value: number; lo: number; hi: number; k: number; n: number }) => `  ${pad(label, 22)} ${pad(pct(p.value), 7)} [${pct(p.lo)} – ${pct(p.hi)}]  ${p.k}/${p.n}`;
  return [
    `${b.target.provider}/${b.target.model}${b.simulated ? "  (SIMULATED — not a real measurement)" : ""}`,
    row("JSON schema valid", s.json_valid), row("Tool calls valid", s.tool_valid), row("Canary match", s.canary_match),
    row("Over-refusal", s.refusal), row("Errors", s.error), row("Output drift", s.drift),
    `  ${pad("Latency p50/p95/p99", 22)} ${Math.round(s.latency_ms.p50.value)} / ${Math.round(s.latency_ms.p95.value)} / ${Math.round(s.latency_ms.p99.value)} ms`
  ].join("\n");
}

export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  const [cmd, ...rest] = argv;
  try {
    switch (cmd) {
      case undefined:
      case "help":
      case "--help":
      case "-h":
        io.out(HELP);
        return EXIT.OK;
      case "--version":
      case "-v":
        io.out("0.1.0");
        return EXIT.OK;
      case "suite": {
        const { values } = parseArgs({ args: rest, options: { json: { type: "boolean" } } });
        if (values.json) io.out(JSON.stringify({ ...DEFAULT_SUITE, sha256: suiteDigest() }, null, 2));
        else {
          io.out(`${DEFAULT_SUITE.id}@${DEFAULT_SUITE.version}  sha256 ${suiteDigest()}`);
          for (const p of DEFAULT_SUITE.probes) io.out(`  ${pad(p.id, 22)} ${pad(p.kind, 12)} ${p.title}`);
        }
        return EXIT.OK;
      }
      case "keygen": {
        const { values } = parseArgs({ args: rest, options: { out: { type: "string", default: ".driftgauge/key.json" } } });
        const path = resolve(io.cwd, values.out!);
        if (existsSync(path)) throw new UsageError(`${values.out} already exists; refusing to overwrite.`);
        const k = loadOrCreateKey(path, io);
        io.out(JSON.stringify({ key_id: k.key_id, public_key: k.publicKey }, null, 2));
        return EXIT.OK;
      }
      case "run": {
        const { values } = parseArgs({ args: rest, options: {
          provider: { type: "string" }, model: { type: "string" }, repeat: { type: "string", default: "5" }, concurrency: { type: "string", default: "4" },
          timeout: { type: "string", default: "60000" }, "base-url": { type: "string" }, key: { type: "string", default: ".driftgauge/key.json" },
          baseline: { type: "string" }, out: { type: "string" }, seed: { type: "string" }, json: { type: "boolean" }, quiet: { type: "boolean" }
        } });
        if (!values.provider || !values.model) throw new UsageError("run needs --provider and --model.");
        const provider = createProvider(values.provider, { env: io.env, baseUrl: values["base-url"], seed: values.seed });
        const baseline = values.baseline ? (readJson(resolve(io.cwd, values.baseline)) as ResultBundle) : undefined;
        const key = loadOrCreateKey(resolve(io.cwd, values.key!), io);
        const started = io.now().toISOString();
        const repeat = Number(values.repeat);
        if (!Number.isInteger(repeat) || repeat < 1 || repeat > 100) throw new UsageError("--repeat must be an integer between 1 and 100.");
        const run = await runSuite({ provider, model: values.model, repeat, concurrency: Number(values.concurrency), timeoutMs: Number(values.timeout), driftBaseline: baseline?.summary.fingerprints && Object.keys(baseline.summary.fingerprints).length ? baseline.summary.fingerprints : undefined,
          onResult: (_r, done, total) => { if (!values.quiet && (done % 24 === 0 || done === total)) io.err(`  ${done}/${total} calls`); } });
        const bundle = buildBundle({ provider: provider.id, model: values.model, endpointHost: provider.endpointHost, simulated: provider.simulated, startedAt: started, finishedAt: io.now().toISOString(), ...run }, key.privateKey);
        const out = values.out ?? join(".driftgauge", "runs", `${bundle.finished_at.slice(0, 10)}_${values.model.replace(/[^a-zA-Z0-9._-]+/g, "_")}_${bundle.bundle_id}.json`);
        const outPath = resolve(io.cwd, out);
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(outPath, JSON.stringify(bundle, null, 2) + "\n");
        if (values.json) io.out(JSON.stringify({ path: out, bundle_id: bundle.bundle_id, summary: bundle.summary }, null, 2));
        else io.out(summaryTable(bundle) + `\n  bundle  ${out}\n  signer  ${bundle.signer.key_id}`);
        if (baseline) {
          const rows = compareSummaries(baseline.summary, bundle.summary);
          const reg = rows.filter((r) => r.regression);
          if (reg.length) {
            io.err(`Regression vs baseline: ${reg.map((r) => metricInfo(r.metric)!.short).join(", ")}`);
            return EXIT.REGRESSION;
          }
        }
        return EXIT.OK;
      }
      case "verify": {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { trust: { type: "string" }, json: { type: "boolean" } } });
        if (!positionals.length) throw new UsageError("verify needs at least one bundle path.");
        const trusted = values.trust ? values.trust.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
        let bad = 0;
        const report = [];
        for (const p of positionals) {
          const v = await verifyBundle(readJson(resolve(io.cwd, p)), { trustedKeyIds: trusted });
          const ok = v.valid && v.trusted !== false;
          if (!ok) bad++;
          report.push({ path: p, ...v });
          if (!values.json) {
            io.out(`${ok ? "VALID  " : "INVALID"} ${p}`);
            for (const c of v.checks) io.out(`  ${c.ok ? "✓" : "✗"} ${pad(c.id, 10)} ${c.detail}`);
          }
        }
        if (values.json) io.out(JSON.stringify(report, null, 2));
        return bad ? EXIT.REGRESSION : EXIT.OK;
      }
      case "compare": {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { alpha: { type: "string" }, json: { type: "boolean" } } });
        if (positionals.length !== 2) throw new UsageError("compare needs <baseline.json> <candidate.json>.");
        const [a, b] = positionals.map((p) => readJson(resolve(io.cwd, p)) as ResultBundle);
        const rows = compareSummaries(a!.summary, b!.summary, { alpha: values.alpha ? Number(values.alpha) : undefined });
        if (values.json) io.out(JSON.stringify(rows, null, 2));
        else for (const r of rows) {
          const info = metricInfo(r.metric)!;
          const change = info.kind === "latency" ? `${r.delta.toFixed(2)}×` : `${r.delta >= 0 ? "+" : ""}${(r.delta * 100).toFixed(1)} pp`;
          io.out(`${r.regression ? "REGRESSED" : "ok       "} ${pad(info.label, 28)} ${pad(formatMetric(r.metric, r.before), 9)} → ${pad(formatMetric(r.metric, r.after), 9)} ${change}${r.p !== null ? `  p=${r.p.toPrecision(2)}` : ""}`);
        }
        return rows.some((r) => r.regression) ? EXIT.REGRESSION : EXIT.OK;
      }
      case "analyze": {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { "fail-on": { type: "string", default: "critical" }, json: { type: "boolean" } } });
        if (!positionals.length) throw new UsageError("analyze needs a directory or bundle paths.");
        const failOn = values["fail-on"]!;
        if (!["critical", "major", "minor", "none"].includes(failOn)) throw new UsageError("--fail-on must be critical, major, minor or none.");
        const bundles = collectBundles(positionals, io.cwd).map((x) => x.bundle);
        const a = analyzeBundles(bundles);
        if (values.json) io.out(JSON.stringify({ models: a.models, days: Object.fromEntries(Object.entries(a.days).map(([k, v]) => [k, v.length])), incidents: a.incidents }, null, 2));
        else {
          io.out(`${bundles.length} bundles · ${a.models.length} models`);
          for (const i of a.incidents) io.out(`  [${i.severity}] ${i.model} ${i.start_day} ${i.title}${i.resolved_day ? " (resolved " + i.resolved_day + ")" : ""}`);
          if (!a.incidents.length) io.out("  No sustained changes detected.");
        }
        const rank = { critical: 3, major: 2, minor: 1 } as const;
        const threshold = failOn === "none" ? 99 : rank[failOn as keyof typeof rank];
        return a.incidents.some((i) => !i.resolved_day && rank[i.severity] >= threshold) ? EXIT.REGRESSION : EXIT.OK;
      }
      case "report": {
        const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { demo: { type: "boolean" }, out: { type: "string", default: "driftgauge-report.html" }, title: { type: "string" }, from: { type: "string" }, to: { type: "string" } } });
        let base;
        if (values.demo) {
          const fleet = generateDemoFleet();
          base = { title: values.title ?? "LLM Reliability Report — Q4 2026 (simulated demo)", slug: "2026-q4", simulated: true, models: fleet.models, days: fleet.days, incidents: fleet.incidents, generatedAt: io.now().toISOString() };
          values.from ??= "2026-10-01";
          values.to ??= fleet.end;
        } else {
          if (!positionals.length) throw new UsageError("report needs --demo or bundle paths.");
          const bundles = collectBundles(positionals, io.cwd).map((x) => x.bundle);
          const a = analyzeBundles(bundles);
          base = { title: values.title ?? "LLM Reliability Report", slug: "custom", simulated: bundles.some((b) => b.simulated), models: a.models.map((id) => ({ id, label: id, adapterLabel: bundles.find((b) => b.target.model === id)!.target.provider })), days: a.days, incidents: a.incidents, generatedAt: io.now().toISOString() };
        }
        const all = Object.values(base.days).flat().map((d) => d.day).sort();
        const input = windowReport(base, values.from ?? all[0] ?? "", values.to ?? all[all.length - 1] ?? "");
        const outPath = resolve(io.cwd, values.out!);
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(outPath, renderReportHtml(input));
        io.out(`Report written to ${values.out} (${input.models.length} models, ${input.incidents.length} changes). Print it to PDF from any browser.`);
        return EXIT.OK;
      }
      case "demo": {
        const { values } = parseArgs({ args: rest, options: { out: { type: "string", default: "driftgauge-demo" } } });
        const dir = resolve(io.cwd, values.out!);
        mkdirSync(dir, { recursive: true });
        const fleet = generateDemoFleet();
        writeFileSync(join(dir, "fleet.simulated.json"), JSON.stringify(fleet) + "\n");
        for (const m of DEMO_MODELS) writeFileSync(join(dir, m.id.replace("/", "_") + ".bundle.json"), JSON.stringify(demoBundle(m.id), null, 2) + "\n");
        io.out(`Wrote simulated fleet (${fleet.models.length} models × ${fleet.days[fleet.models[0]!.id]!.length} days, ${fleet.incidents.length} scripted incidents) and ${DEMO_MODELS.length} signed demo bundles to ${values.out}. SIMULATED DATA — not real measurements.`);
        return EXIT.OK;
      }
      default:
        throw new UsageError(`Unknown command "${cmd}".\n\n${HELP}`);
    }
  } catch (e) {
    if (e instanceof UsageError || (e as { code?: string }).code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" || (e as { code?: string }).code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      io.err((e as Error).message);
      return EXIT.USAGE;
    }
    if (e instanceof DgError) {
      io.err(`${e.code}: ${e.message}`);
      return EXIT.CONFIG;
    }
    if (e instanceof SyntaxError) {
      io.err("Invalid JSON: " + e.message);
      return EXIT.USAGE;
    }
    throw e;
  }
}

const invokedDirectly = (() => {
  try {
    return import.meta.url === new URL("file://" + resolve(process.argv[1] ?? "")).href || /driftgauge$/.test(process.argv[1] ?? "");
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    process.stderr.write(String((e as Error)?.stack ?? e) + "\n");
    process.exit(3);
  });
}
