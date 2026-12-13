import type { Metadata } from "next";
import Link from "next/link";
import { mergeAggregates, metricInfo, metricValue, METRICS, sparkline, type MetricKey } from "@driftgauge/core";
import { AppShell } from "@/components/app-shell";
import { Card, Chart, Grade, Kpi, PageHeader, SeverityBadge, SimBanner, StatusPill } from "@/components/ui";
import { colorFor, fleetChart, fmt, weeklyStatus } from "@/lib/charts";
import { fleet, modelHref } from "@/server/data";

export const metadata: Metadata = { title: "Fleet health" };

const TABS: MetricKey[] = ["json_valid", "tool_valid", "refusal", "drift", "error", "p50", "p99"];
const CELL = { ok: "bg-emerald-400/80", minor: "bg-blue-400", major: "bg-amber-400", critical: "bg-red-500" } as const;

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const metric = (TABS.find((t) => t === sp.metric) ?? "json_valid") as MetricKey;
  const info = metricInfo(metric)!;
  const f = fleet();
  const open = f.incidents.filter((i) => !i.resolved_day);
  const last7 = mergeAggregates("fleet", f.models.flatMap((m) => m.days.slice(-7)));
  const worstP99 = [...f.models].sort((a, b) => metricValue(mergeAggregates("x", b.days.slice(-7)), "p99") - metricValue(mergeAggregates("x", a.days.slice(-7)), "p99"))[0];
  const weeks = 17;
  return (
    <AppShell active="/dashboard">
      <PageHeader eyebrow="Observatory" title="Fleet health" sub={<>Last data {f.end} · {f.models.length} models · suite dg-core@2026.12.0</>}>
        <Link href="/reports/2026-q4" className="rounded-[10px] border border-line bg-surface px-3.5 py-2 text-[14px] font-medium hover:bg-paper">Quarterly report →</Link>
      </PageHeader>
      <div className="space-y-6 px-5 py-6 md:px-10">
        {f.simulated && <SimBanner />}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi testId="kpi-models" label="Models monitored" value={f.models.length} hint={`${f.models.reduce((s, m) => s + m.days.reduce((a, d) => a + d.calls, 0), 0).toLocaleString("en-US")} probe calls`} />
          <Kpi testId="kpi-open" label="Open incidents" value={open.length} tone={open.length ? "bad" : "good"} hint={`${f.incidents.length - open.length} resolved`} />
          <Kpi label="Fleet JSON validity · 7d" value={fmt("json_valid", metricValue(last7, "json_valid"))} hint={`tool calls ${fmt("tool_valid", metricValue(last7, "tool_valid"))}`} />
          <Kpi label="Worst p99 · 7d" value={worstP99 ? fmt("p99", metricValue(mergeAggregates("x", worstP99.days.slice(-7)), "p99")) : "—"} hint={worstP99?.model.label} tone="bad" />
        </div>

        <Card title={info.label} padded={false} testId="fleet-chart-card" action={
          <nav aria-label="Metric" className="flex flex-wrap gap-1" data-testid="metric-tabs">
            {TABS.map((t) => (
              <Link key={t} href={"/dashboard?metric=" + t} scroll={false} aria-current={t === metric ? "true" : undefined} className={"rounded-lg px-2.5 py-1 text-[12.5px] font-medium " + (t === metric ? "bg-ink text-white" : "text-sub hover:bg-paper")}>{metricInfo(t)!.short}</Link>
            ))}
          </nav>
        }>
          <div className="px-5 pt-4">
            <p className="text-[13px] text-muted">{info.help}</p>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-sub">
              {f.models.map((m, i) => <span key={m.model.id} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: colorFor(i) }} />{m.model.label}</span>)}
            </div>
          </div>
          <Chart testId="fleet-chart" className="px-3 pb-3 pt-1" svg={fleetChart(f.models, metric, "fleet-" + metric)} />
        </Card>

        <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          <Card title="Model scorecards · last 7 days" padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13.5px]" data-testid="scorecards">
                <caption className="sr-only">Per-model health over the last seven days</caption>
                <thead className="border-b border-line bg-paper/60 text-[11.5px] uppercase tracking-wider text-muted">
                  <tr><th scope="col" className="px-5 py-2.5">Model</th><th scope="col" className="px-3 py-2.5">Grade</th><th scope="col" className="px-3 py-2.5">{info.short} · 60d</th><th scope="col" className="px-3 py-2.5 text-right">{info.short}</th><th scope="col" className="px-3 py-2.5 text-right">p99</th><th scope="col" className="px-5 py-2.5 text-right">Open</th></tr>
                </thead>
                <tbody>
                  {f.models.map((m, i) => {
                    const sc = m.scorecard.metrics.find((x) => x.metric === metric)!;
                    const p99 = m.scorecard.metrics.find((x) => x.metric === "p99")!;
                    return (
                      <tr key={m.model.id} className="border-b border-line/70 last:border-0 hover:bg-paper/60">
                        <td className="px-5 py-3"><Link className="font-semibold text-ink hover:text-link" href={modelHref(m.model.id)}>{m.model.label}</Link><div className="mono text-[11.5px] text-muted">{m.model.id} · {m.model.adapter_label}</div></td>
                        <td className="px-3 py-3"><div className="flex items-center gap-2"><Grade grade={m.scorecard.grade} /><span className="tabular text-muted">{m.scorecard.score}</span></div></td>
                        <td className="px-3 py-3"><div dangerouslySetInnerHTML={{ __html: sparkline(m.days.slice(-60).map((d) => metricValue(d, metric)), { width: 130, height: 28, color: colorFor(i), label: m.model.label + " " + info.label + " trend" }) }} /></td>
                        <td className="tabular px-3 py-3 text-right font-medium">{fmt(metric, sc.value)}</td>
                        <td className="tabular px-3 py-3 text-right">{fmt("p99", p99.value)}</td>
                        <td className="px-5 py-3 text-right">{m.openIncidents ? <span className="inline-grid min-w-6 place-items-center rounded-full bg-red-50 px-1.5 text-[12px] font-semibold text-red-700">{m.openIncidents}</span> : <span className="text-muted">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Recent changes" action={<Link href="/incidents" className="text-[13px] font-medium text-link hover:underline">All incidents →</Link>} padded={false}>
            <ol className="divide-y divide-line" data-testid="recent-incidents">
              {f.incidents.slice(0, 6).map((i) => (
                <li key={i.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2"><SeverityBadge severity={i.severity} /><StatusPill resolved={i.resolved_day} /></div>
                  <Link href={"/incidents#" + i.id} className="mt-1.5 block text-[13.5px] font-medium leading-snug text-ink hover:text-link">{i.title}</Link>
                  <p className="mt-0.5 text-[12.5px] text-muted">{f.models.find((m) => m.model.id === i.model)?.model.label} · since {i.start_day}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <Card title={`Weekly status · last ${weeks} weeks`} testId="heatmap">
          <div className="overflow-x-auto">
            <table className="text-[12.5px]">
              <caption className="sr-only">Worst incident severity open during each week, per model</caption>
              <tbody>
                {f.models.map((m) => (
                  <tr key={m.model.id}>
                    <th scope="row" className="whitespace-nowrap pr-4 text-left font-medium text-sub">{m.model.label}</th>
                    {weeklyStatus(m, weeks).map((s, w) => <td key={w} className="p-[3px]"><span title={s === "ok" ? "Healthy" : s + " incident open"} className={"block h-5 w-7 rounded-[5px] " + CELL[s]} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-[12px] text-muted">
            {(["ok", "minor", "major", "critical"] as const).map((s) => <span key={s} className="inline-flex items-center gap-1.5"><span className={"size-3 rounded-[3px] " + CELL[s]} />{s === "ok" ? "healthy" : s}</span>)}
          </div>
        </Card>
        <p className="text-[12px] text-muted">Metrics: {METRICS.map((m) => m.short).join(" · ")}. Charts are 7-day rolling means; detection runs on daily counts.</p>
      </div>
    </AppShell>
  );
}
