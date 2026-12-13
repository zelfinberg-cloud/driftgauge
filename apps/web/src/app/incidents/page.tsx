import type { Metadata } from "next";
import Link from "next/link";
import { metricInfo } from "@driftgauge/core";
import { AppShell } from "@/components/app-shell";
import { Chart, PageHeader, SeverityBadge, SimBanner, StatusPill } from "@/components/ui";
import { fmt, incidentChart } from "@/lib/charts";
import { fleet, modelHref } from "@/server/data";

export const metadata: Metadata = { title: "Incidents" };

export default async function Incidents({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const status = (await searchParams).status === "open" ? "open" : "all";
  const f = fleet();
  const list = f.incidents.filter((i) => status === "all" || !i.resolved_day);
  const months = new Map<string, typeof list>();
  for (const i of list) {
    const key = new Date(i.start_day + "T00:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    months.set(key, [...(months.get(key) ?? []), i]);
  }
  return (
    <AppShell active="/incidents">
      <PageHeader eyebrow="Change log" title="Incident timeline" sub="Every sustained change the detector confirmed, with its statistical evidence.">
        <nav aria-label="Filter" className="flex rounded-[10px] border border-line bg-paper p-0.5 text-[13px]">
          {(["all", "open"] as const).map((s) => <Link key={s} href={s === "all" ? "/incidents" : "/incidents?status=open"} aria-current={status === s ? "true" : undefined} className={"rounded-lg px-3 py-1.5 font-medium " + (status === s ? "bg-surface text-ink shadow-sm" : "text-muted")}>{s === "all" ? "All" : "Open only"}</Link>)}
        </nav>
      </PageHeader>
      <div className="space-y-8 px-5 py-6 md:px-10">
        {f.simulated && <SimBanner compact />}
        {!list.length && <p className="text-muted">No incidents.</p>}
        {[...months.entries()].map(([month, items]) => (
          <section key={month}>
            <h2 className="mono text-[12px] uppercase tracking-[0.16em] text-muted">{month}</h2>
            <ol className="relative mt-3 space-y-4 border-l-2 border-line pl-6" data-testid="timeline">
              {items.map((i) => {
                const m = f.models.find((x) => x.model.id === i.model)!;
                const info = metricInfo(i.metric)!;
                const latency = info.kind === "latency";
                return (
                  <li key={i.id} id={i.id} className="scroll-mt-24">
                    <span aria-hidden="true" className={"absolute -left-[7px] mt-5 size-3 rounded-full ring-4 ring-paper " + (i.severity === "critical" ? "bg-red-500" : i.severity === "major" ? "bg-amber-500" : "bg-blue-500")} />
                    <article className="rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]" data-testid="incident-card">
                      <div className="flex flex-wrap items-center gap-2"><SeverityBadge severity={i.severity} /><StatusPill resolved={i.resolved_day} /><Link href={modelHref(i.model)} className="text-[13px] font-medium text-link hover:underline">{m.model.label}</Link><span className="text-[12.5px] text-muted">· {m.model.adapter_label}</span></div>
                      <h3 className="mt-2 text-[17px] font-semibold tracking-tight">{i.title}</h3>
                      <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_1.3fr]">
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                          <div><dt className="text-muted">Change point</dt><dd className="tabular font-medium">{i.start_day}</dd></div>
                          <div><dt className="text-muted">Detected</dt><dd className="tabular font-medium">{i.detected_day}</dd></div>
                          <div><dt className="text-muted">Before → after</dt><dd className="tabular font-medium">{fmt(i.metric, i.before)} → {fmt(i.metric, i.after)}</dd></div>
                          <div><dt className="text-muted">Effect (95% CI)</dt><dd className="tabular font-medium">{latency ? `${i.delta.toFixed(2)}× (${i.lo.toFixed(2)}–${i.hi.toFixed(2)}×)` : `${(i.delta * 100).toFixed(1)} pp (${(i.lo * 100).toFixed(1)} to ${(i.hi * 100).toFixed(1)})`}</dd></div>
                          <div><dt className="text-muted">p-value</dt><dd className="tabular font-medium">{i.p_value < 1e-6 ? "< 10⁻⁶" : i.p_value.toExponential(1)}</dd></div>
                          <div><dt className="text-muted">CUSUM statistic</dt><dd className="tabular font-medium">{i.cusum.toFixed(1)} (h = {latency ? 6 : 5})</dd></div>
                          <div className="col-span-2"><dt className="text-muted">Recovery</dt><dd className="font-medium">{i.resolved_day ? `Returned toward baseline on ${i.resolved_day}` : "Not yet recovered"}</dd></div>
                        </dl>
                        <Chart svg={incidentChart(m, i, "ic-" + i.id.replace(/[^a-z0-9]/gi, ""))} />
                      </div>
                    </article>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
