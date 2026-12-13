import Link from "next/link";
import { sparkline } from "@driftgauge/core";
import { Chart, Grade, Logo, SeverityBadge } from "@/components/ui";
import { colorFor, fleetChart, fmt } from "@/lib/charts";
import { fleet, modelHref } from "@/server/data";
import { PLANS } from "@/server/services/billing";

const CATCHES = [
  { metric: "json_valid", title: "Structured output breaks", body: "Golden JSON-schema tasks catch code fences, trailing prose, missing fields and type flips the day a model update ships." },
  { metric: "tool_valid", title: "Tool calls go wrong", body: "Tool-selection and argument-schema probes catch wrong tools, prose instead of calls and malformed arguments." },
  { metric: "drift", title: "Silent output drift", body: "Temperature-0 canary fingerprints change when the model behind an endpoint changes — even if answers still pass." },
  { metric: "refusal", title: "Refusal-rate shifts", body: "Benign prompts that should be answered reveal over-refusal regressions after safety-policy updates." },
  { metric: "p99", title: "Tail latency", body: "p50 can stay flat while p99 doubles. Order-statistic intervals and CUSUM separate real shifts from noise." },
  { metric: "error", title: "Error storms", body: "429/5xx/timeout rates per endpoint and route, with recovery detection so incidents close themselves." }
] as const;

export default function Landing() {
  const f = fleet();
  const hero = f.models.find((m) => m.model.id === "sim/meridian-pro") ?? f.models[0];
  const sevRank = { critical: 0, major: 1, minor: 2 } as const;
  return (
    <div className="bg-midnight text-white">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-midnight/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between px-5">
          <Logo />
          <nav aria-label="Primary" className="flex items-center gap-5 text-[14px] text-white/70 md:gap-7">
            <a className="hidden hover:text-white sm:inline" href="#how">How it works</a>
            <Link className="hidden hover:text-white sm:inline" href="/reports">Reports</Link>
            <a className="hidden hover:text-white sm:inline" href="#pricing">Pricing</a>
            <a className="hidden hover:text-white sm:inline" href="https://github.com/zelfinberg-cloud/driftgauge">GitHub</a>
            <Link data-testid="open-dashboard" className="rounded-[10px] bg-white px-3.5 py-2 font-medium text-midnight hover:bg-white/90" href="/dashboard">Open dashboard</Link>
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_0%,rgba(34,211,238,0.16),transparent_70%)]" />
        <div className="relative mx-auto grid max-w-[1240px] gap-12 px-5 pb-20 pt-16 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <div>
            <p className="mono inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11.5px] uppercase tracking-[0.14em] text-gauge"><span className="size-1.5 rounded-full bg-gauge" />Open-source · Apache-2.0</p>
            <h1 className="mt-6 text-[42px] font-bold leading-[1.04] tracking-[-0.03em] md:text-[58px]">Your model changed last Tuesday. <span className="text-gauge">Did you notice?</span></h1>
            <p className="mt-6 max-w-[560px] text-[17px] leading-relaxed text-white/70">DriftGauge continuously probes the LLM APIs you ship on — OpenAI, Anthropic, Gemini, Mistral and any OpenRouter-compatible endpoint — and tells you, with statistics and signed evidence, when JSON output breaks, tool calls go wrong, refusals spike, outputs silently drift or tail latency doubles.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/dashboard" className="rounded-xl bg-gauge px-5 py-3 text-[15px] font-semibold text-midnight shadow-[0_8px_30px_rgba(34,211,238,0.25)] hover:bg-cyan-300">Explore the live demo</Link>
              <Link href="/reports/2026-q4" className="rounded-xl border border-white/15 px-5 py-3 text-[15px] font-medium text-white hover:bg-white/[0.06]">Read the Q4 report</Link>
            </div>
            <div className="mt-8 max-w-[560px] rounded-xl border border-white/10 bg-panel p-4">
              <p className="mono text-[11px] uppercase tracking-[0.14em] text-white/45">Run it on your own keys</p>
              <pre data-testid="install-command" className="mono mt-2 overflow-x-auto text-[13px] leading-relaxed text-white/90"><span className="text-white/40">$ </span>npx @driftgauge/cli run --provider openai --model gpt-4.1-mini{"\n"}<span className="text-white/40">$ </span>npx @driftgauge/cli verify .driftgauge/runs/*.json</pre>
            </div>
          </div>
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-panel p-5 shadow-[0_30px_80px_rgba(0,0,0,0.35)]">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[13px] text-white/50">{hero?.model.label} · {hero?.model.adapter_label}</p>
                  <p className="text-[18px] font-semibold">Tail latency doubled. Median didn&apos;t move.</p>
                </div>
                <span className="mono rounded-md bg-red-500/15 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-red-300">p99 incident</span>
              </div>
              {hero && <Chart className="mt-3" svg={fleetChart(f.models, "p99", "hero-p99", { dark: true, height: 250, only: [hero.model.id, "sim/meridian-flash"] })} />}
              <p className="mt-2 text-[12px] text-white/40">Simulated demo data · fictional models · dashed line = detected change point</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {f.models.slice(0, 4).map((m, i) => (
                <Link key={m.model.id} href={modelHref(m.model.id)} className="rounded-xl border border-white/10 bg-panel/70 p-3 hover:border-white/20">
                  <div className="flex items-center justify-between"><span className="text-[13px] font-medium">{m.model.label}</span><Grade grade={m.scorecard.grade} /></div>
                  <div className="mt-2" dangerouslySetInnerHTML={{ __html: sparkline(m.days.slice(-60).map((d) => d.json_valid.n ? d.json_valid.k / d.json_valid.n : 0), { width: 220, height: 28, color: colorFor(i), label: m.model.label + " JSON validity trend" }) }} />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="catches" className="border-t border-white/[0.06] bg-[#0d1526]">
        <div className="mx-auto max-w-[1240px] px-5 py-20">
          <h2 className="text-[32px] font-bold tracking-tight">Six ways production LLMs fail silently</h2>
          <p className="mt-3 max-w-[680px] text-[16px] text-white/60">Status pages report outages. Leaderboards report capability. Neither tells you that the model behind your endpoint started wrapping JSON in code fences on Tuesday.</p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CATCHES.map((c) => {
              const inc = [...f.incidents].filter((i) => i.metric === c.metric).sort((a, b) => sevRank[a.severity] - sevRank[b.severity])[0];
              return (
                <div key={c.metric} className="rounded-2xl border border-white/[0.08] bg-panel p-5">
                  <p className="text-[16px] font-semibold">{c.title}</p>
                  <p className="mt-2 text-[14px] leading-relaxed text-white/60">{c.body}</p>
                  {inc && <p className="mt-4 border-t border-white/[0.07] pt-3 text-[12.5px] text-white/50"><SeverityBadge severity={inc.severity} /> <span className="ml-1">{inc.title}</span></p>}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="how" className="border-t border-white/[0.06]">
        <div className="mx-auto max-w-[1240px] px-5 py-20">
          <h2 className="text-[32px] font-bold tracking-tight">Measurement you can audit</h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              ["01", "Probe", "A versioned, content-addressed suite of 24 deterministic probes — golden JSON-schema tasks, tool calls, exact-match canaries and benign prompts — runs at temperature 0 on your keys via the CLI, GitHub Action or Docker image."],
              ["02", "Sign", "Every run becomes an Ed25519-signed bundle over RFC 8785 canonical JSON. Verification recomputes the summary from raw results, so neither a byte nor a statistic can change unnoticed."],
              ["03", "Detect", "Two-sided CUSUM finds sustained shifts; a two-proportion z-test or log-scale Welch test confirms them with effect sizes, 95% intervals and p-values. Recoveries close incidents."]
            ].map(([n, t, b]) => (
              <div key={n} className="rounded-2xl border border-white/[0.08] p-6">
                <p className="mono text-[13px] text-gauge">{n}</p>
                <p className="mt-2 text-[20px] font-semibold">{t}</p>
                <p className="mt-2 text-[14.5px] leading-relaxed text-white/60">{b}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 overflow-hidden rounded-2xl border border-white/[0.08]">
            <table className="w-full text-left text-[14px]">
              <caption className="sr-only">Simulated demo fleet scorecards</caption>
              <thead className="bg-white/[0.03] text-[11.5px] uppercase tracking-wider text-white/45"><tr><th scope="col" className="px-4 py-3">Model (simulated)</th><th scope="col" className="hidden px-4 py-3 sm:table-cell">Adapter</th><th scope="col" className="px-4 py-3">Grade</th><th scope="col" className="px-4 py-3">JSON valid</th><th scope="col" className="hidden px-4 py-3 md:table-cell">p99</th><th scope="col" className="px-4 py-3">Open</th></tr></thead>
              <tbody>
                {f.models.map((m) => {
                  const g = (k: string) => m.scorecard.metrics.find((x) => x.metric === k)!;
                  return (
                    <tr key={m.model.id} className="border-t border-white/[0.06]">
                      <td className="px-4 py-3"><Link className="font-medium hover:text-gauge" href={modelHref(m.model.id)}>{m.model.label}</Link></td>
                      <td className="hidden px-4 py-3 text-white/55 sm:table-cell">{m.model.adapter_label}</td>
                      <td className="px-4 py-3"><Grade grade={m.scorecard.grade} /></td>
                      <td className="tabular px-4 py-3">{fmt("json_valid", g("json_valid").value)}</td>
                      <td className="tabular hidden px-4 py-3 md:table-cell">{fmt("p99", g("p99").value)}</td>
                      <td className="px-4 py-3">{m.openIncidents ? <span className="text-red-300">{m.openIncidents}</span> : <span className="text-white/40">0</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[12.5px] text-white/40">All figures above are SIMULATED by the built-in deterministic provider with scripted incidents. Model names are fictional.</p>
        </div>
      </section>

      <section id="pricing" data-testid="pricing" className="border-t border-white/[0.06] bg-[#0d1526]">
        <div className="mx-auto max-w-[1240px] px-5 py-20">
          <h2 className="text-[32px] font-bold tracking-tight">Free to self-host. Pay for the hosted observatory.</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.id} className={"rounded-2xl border p-6 " + (p.id === "team" ? "border-gauge/50 bg-panel shadow-[0_0_0_1px_rgba(34,211,238,0.2)]" : "border-white/[0.08] bg-panel/60")}>
                <p className="text-[15px] font-semibold">{p.name}</p>
                <p className="mt-2"><span className="text-[36px] font-bold tracking-tight">${p.price}</span><span className="text-white/50">{p.price ? "/mo" : " forever"}</span></p>
                <p className="mt-2 text-[14px] text-white/60">{p.blurb}</p>
                <ul className="mt-5 space-y-2 text-[14px] text-white/75">{p.features.map((x) => <li key={x} className="flex gap-2"><span aria-hidden="true" className="text-gauge">✓</span>{x}</li>)}</ul>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[13px] text-white/45">Billing runs through Paddle (merchant of record). You always pay your own model-provider costs; DriftGauge never resells API calls.</p>
        </div>
      </section>

      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-5 py-10 text-[13px] text-white/45">
          <Logo />
          <p>Apache-2.0 · Suite dg-core@2026.12.0 · Demo data is simulated and fictional.</p>
        </div>
      </footer>
    </div>
  );
}
