import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { metricInfo, METRICS, type MetricKey } from "@driftgauge/core";
import { AppShell } from "@/components/app-shell";
import { Card, Chart, Grade, PageHeader, SeverityBadge, SimBanner, StatusPill } from "@/components/ui";
import { fmt, modelMetricChart } from "@/lib/charts";
import { getRepository } from "@/server/context";
import { modelView } from "@/server/data";

type Params = { params: Promise<{ id: string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  return { title: (await params).id.map(decodeURIComponent).join("/") };
}

function deltaText(metric: MetricKey, delta: number) {
  const info = metricInfo(metric)!;
  if (info.kind === "latency") {
    const worse = delta > 1.05;
    const better = delta < 0.95;
    return { text: (delta >= 1 ? "+" : "") + ((delta - 1) * 100).toFixed(0) + "% vs prior 7d", tone: worse ? "text-red-600" : better ? "text-emerald-600" : "text-muted" };
  }
  const pp = delta * 100;
  const bad = info.bad === "down" ? pp < -0.5 : pp > 0.5;
  const good = info.bad === "down" ? pp > 0.5 : pp < -0.5;
  return { text: (pp >= 0 ? "+" : "") + pp.toFixed(1) + " pp vs prior 7d", tone: bad ? "text-red-600" : good ? "text-emerald-600" : "text-muted" };
}

export default async function ModelPage({ params }: Params) {
  const id = (await params).id.map(decodeURIComponent).join("/");
  const v = modelView(id);
  if (!v) notFound();
  const bundles = getRepository().listBundles({ modelId: id, limit: 10 });
  const charts: MetricKey[] = ["json_valid", "tool_valid", "refusal", "drift", "canary_match", "error"];
  return (
    <AppShell active="/dashboard">
      <PageHeader eyebrow={v.model.adapter_label + (v.model.simulated ? " · simulated" : "")} title={<span className="flex items-center gap-3">{v.model.label}<span className="mono text-[14px] font-normal text-muted">{v.model.id}</span></span>} sub={v.model.description}>
        <div className="flex items-center gap-3" data-testid="model-grade">
          <div className="text-right"><p className="text-[12px] text-muted">Health score · 7d</p><p className="tabular text-[22px] font-bold">{v.scorecard.score}</p></div>
          <Grade grade={v.scorecard.grade} size="lg" />
        </div>
      </PageHeader>
      <div className="space-y-6 px-5 py-6 md:px-10">
        {v.model.simulated && <SimBanner compact />}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="metric-cards">
          {METRICS.filter((m) => m.id !== "p95").map((m) => {
            const s = v.scorecard.metrics.find((x) => x.metric === m.id)!;
            const d = deltaText(m.id, s.delta);
            return (
              <div key={m.id} className="rounded-2xl border border-line bg-surface px-4 py-3.5" title={m.help}>
                <p className="text-[12.5px] font-medium text-muted">{m.label}</p>
                <p className="tabular mt-1 text-[22px] font-bold tracking-tight">{fmt(m.id, s.value)}</p>
                <p className="tabular text-[11.5px] text-muted">{m.kind === "latency" ? "7-day range" : "95% CI"} {fmt(m.id, s.lo)} – {fmt(m.id, s.hi)}</p>
                <p className={"tabular mt-1 text-[12px] font-medium " + d.tone}>{d.text}</p>
              </div>
            );
          })}
        </div>
        {v.incidents.length > 0 && (
          <Card title={`Detected changes (${v.incidents.length})`} padded={false}>
            <ul className="divide-y divide-line">
              {v.incidents.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div className="flex min-w-0 items-center gap-3"><SeverityBadge severity={i.severity} /><Link href={"/incidents#" + i.id} className="truncate text-[14px] font-medium hover:text-link">{i.title}</Link></div>
                  <div className="flex items-center gap-3 text-[12.5px] text-muted"><span>since {i.start_day}</span><StatusPill resolved={i.resolved_day} /></div>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Latency" padded={false}><Chart testId="latency-chart" className="px-3 py-3" svg={modelMetricChart(v, "p99", "m-lat")} /></Card>
        <div className="grid gap-6 xl:grid-cols-2">
          {charts.map((m, i) => (
            <Card key={m} title={metricInfo(m)!.label} padded={false}><Chart className="px-3 py-3" svg={modelMetricChart(v, m, "m-" + m, ["#2563eb", "#7c3aed", "#db2777", "#0d9488", "#ea580c", "#475569"][i], 640)} /></Card>
          ))}
        </div>
        <Card title="Signed result bundles" padded={false}>
          {bundles.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead className="border-b border-line bg-paper/60 text-[11.5px] uppercase tracking-wider text-muted"><tr><th scope="col" className="px-5 py-2.5">Bundle</th><th scope="col" className="px-3 py-2.5">Day</th><th scope="col" className="px-3 py-2.5">Signer</th><th scope="col" className="px-3 py-2.5">Trust</th></tr></thead>
                <tbody>
                  {bundles.map((b) => (
                    <tr key={b.id} className="border-b border-line/70 last:border-0">
                      <td className="mono px-5 py-2.5 text-[12px]">{b.id}</td>
                      <td className="px-3 py-2.5">{b.day}</td>
                      <td className="mono px-3 py-2.5 text-[12px]">{b.key_id}</td>
                      <td className="px-3 py-2.5">{b.simulated ? <span className="text-amber-700">demo key (simulated)</span> : b.trusted ? <span className="text-emerald-700">trusted signer</span> : <span className="text-muted">valid, unregistered signer</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="px-5 py-4 text-[13.5px] text-muted">No bundles stored for this model yet.</p>}
          <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">Verify any bundle offline with <span className="mono">npx @driftgauge/cli verify bundle.json</span> or on the <Link className="text-link hover:underline" href="/verify">verify page</Link>.</p>
        </Card>
      </div>
    </AppShell>
  );
}
