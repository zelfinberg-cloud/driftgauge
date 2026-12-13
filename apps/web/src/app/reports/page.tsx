import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { PageHeader, SimBanner } from "@/components/ui";
import { fleet } from "@/server/data";
import { listReports } from "@/server/reports";

export const metadata: Metadata = { title: "Reports" };

export default function Reports() {
  const reports = listReports();
  const f = fleet();
  return (
    <AppShell active="/reports">
      <PageHeader eyebrow="Publications" title="Quarterly reliability reports" sub="Static, script-free HTML with inline SVG charts — print to PDF from any browser or generate them with the CLI." />
      <div className="space-y-6 px-5 py-6 md:px-10">
        {f.simulated && <SimBanner compact />}
        <div className="grid gap-4 md:grid-cols-2" data-testid="report-list">
          {reports.map((r) => {
            const inc = f.incidents.filter((i) => i.start_day >= r.from && i.start_day <= r.to).length;
            return (
              <Link key={r.slug} href={"/reports/" + r.slug} className="group rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-link/40 hover:shadow-md">
                <p className="mono text-[11.5px] uppercase tracking-[0.14em] text-muted">{r.slug.toUpperCase().replace("-", " · ")}{r.partial ? " · partial" : ""}</p>
                <p className="mt-2 text-[19px] font-semibold tracking-tight group-hover:text-link">{r.title}</p>
                <p className="mt-2 text-[13.5px] text-sub">{r.from} → {r.to} · {f.models.length} models · {inc} detected changes</p>
              </Link>
            );
          })}
        </div>
        <div className="rounded-2xl border border-line bg-surface p-5 text-[13.5px] text-sub">
          Generate the same report from your own bundles: <span className="mono rounded bg-paper px-1.5 py-0.5 text-[12.5px]">npx @driftgauge/cli report .driftgauge/runs --out report.html</span>
        </div>
      </div>
    </AppShell>
  );
}
