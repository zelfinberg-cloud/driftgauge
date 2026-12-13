import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { REPORT_CSS } from "@driftgauge/core";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { listReports, reportBody } from "@/server/reports";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const slug = (await params).slug;
  const r = listReports().find((x) => x.slug === slug);
  return { title: r?.title ?? "Report" };
}

export default async function ReportPage({ params }: Params) {
  const slug = (await params).slug;
  const meta = listReports().find((r) => r.slug === slug);
  const body = meta ? reportBody(slug) : null;
  if (!meta || !body) notFound();
  return (
    <AppShell active="/reports">
      <div className="no-print">
        <PageHeader eyebrow={meta.from + " → " + meta.to} title={meta.title}>
          <div className="flex gap-2">
            <a href={"/reports/" + slug + "/download"} className="rounded-[10px] bg-ink px-3.5 py-2 text-[14px] font-medium text-white hover:bg-ink/90" data-testid="download-report">Download HTML</a>
            <PrintButton />
          </div>
        </PageHeader>
      </div>
      <style>{REPORT_CSS}</style>
      <div className="dg-report-embed px-5 py-8 md:px-10" data-testid="report-body">
        <div className="rounded-2xl border border-line bg-surface p-6 md:p-10" dangerouslySetInnerHTML={{ __html: body }} />
      </div>
    </AppShell>
  );
}
