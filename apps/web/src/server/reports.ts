import { renderReportBody, renderReportHtml, windowReport, type ReportInput } from "@driftgauge/core";
import { fleet } from "./data";

export interface ReportMeta {
  slug: string;
  title: string;
  from: string;
  to: string;
  partial: boolean;
}

const QUARTERS = [
  ["q1", "01-01", "03-31"],
  ["q2", "04-01", "06-30"],
  ["q3", "07-01", "09-30"],
  ["q4", "10-01", "12-31"]
] as const;

/** One report per calendar quarter that has data (Backblaze-style), newest first. */
export function listReports(): ReportMeta[] {
  const f = fleet();
  const all = f.models.flatMap((m) => m.days.map((d) => d.day)).sort();
  if (!all.length) return [];
  const first = all[0]!;
  const last = all[all.length - 1]!;
  const out: ReportMeta[] = [];
  for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) {
    for (const [q, a, b] of QUARTERS) {
      const from = `${y}-${a}`;
      const to = `${y}-${b}`;
      if (to < first || from > last) continue;
      const realFrom = from < first ? first : from;
      const realTo = to > last ? last : to;
      out.push({ slug: `${y}-${q}`, title: `LLM Reliability Report — ${q.toUpperCase()} ${y}${f.simulated ? " (simulated demo)" : ""}`, from: realFrom, to: realTo, partial: realFrom !== from || realTo !== to });
    }
  }
  return out.reverse();
}

export function reportInput(slug: string): ReportInput | null {
  const meta = listReports().find((r) => r.slug === slug);
  if (!meta) return null;
  const f = fleet();
  const days = Object.fromEntries(f.models.map((m) => [m.model.id, m.days]));
  return windowReport({ title: meta.title, slug, simulated: f.simulated, models: f.models.map((m) => ({ id: m.model.id, label: m.model.label, adapterLabel: m.model.adapter_label })), days, incidents: f.incidents, generatedAt: f.end + "T23:59:59Z" }, meta.from, meta.to);
}

export const reportBody = (slug: string) => {
  const input = reportInput(slug);
  // The page already has an <h1>; demote the embedded report title so each page has exactly one h1.
  return input ? renderReportBody(input).replace(/<h1>([\s\S]*?)<\/h1>/, '<h2 class="dg-title">$1</h2>') : null;
};

export const reportHtml = (slug: string) => {
  const input = reportInput(slug);
  return input ? renderReportHtml(input) : null;
};
