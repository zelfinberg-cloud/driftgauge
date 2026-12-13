import { formatMetric, metricInfo, metricValue, scorecard, type DailyAggregate, type Incident, type MetricKey } from "./analysis.js";
import { esc, lineChart, PALETTE, rolling } from "./svg.js";
import { DEFAULT_SUITE, probeCounts, suiteDigest } from "./suite.js";

export interface ReportInput {
  title: string;
  slug: string;
  period: { from: string; to: string };
  simulated: boolean;
  models: { id: string; label: string; adapterLabel: string }[];
  days: Record<string, DailyAggregate[]>;
  incidents: Incident[];
  generatedAt: string;
}

const pct = (v: number) => (Math.round(v * 1000) / 10).toFixed(1) + "%";
const ms = (v: number) => (v >= 1000 ? (v / 1000).toFixed(1) + "s" : Math.round(v) + "ms");

function chartFor(input: ReportInput, metric: MetricKey, id: string): string {
  const info = metricInfo(metric)!;
  const models = input.models;
  const first = input.days[models[0]!.id] ?? [];
  const labels = first.map((d) => d.day.slice(5));
  const incidentX = input.incidents.filter((i) => i.metric === metric).map((i) => ({ x: first.findIndex((d) => d.day === i.start_day), label: `${i.model}: ${i.title}` })).filter((m) => m.x >= 0);
  const series = models.map((m, i) => {
    const vals = rolling((input.days[m.id] ?? []).map((d) => metricValue(d, metric)), 7);
    return { id: m.id, label: m.label, color: PALETTE[i % PALETTE.length]!, points: vals.map((y, x) => ({ x, y })) };
  });
  const isLatency = info.kind === "latency";
  return lineChart(series, { id, title: info.label + " (7-day rolling)", desc: info.help, xLabels: labels, yFormat: isLatency ? ms : pct, yMin: isLatency ? 0 : undefined, markers: incidentX });
}

/** The report body (no <html> shell) — embeddable in the web app. */
export function renderReportBody(input: ReportInput): string {
  const cards = input.models.map((m) => ({ m, sc: scorecard(input.days[m.id] ?? []), open: input.incidents.filter((i) => i.model === m.id && !i.resolved_day).length }));
  const sevRank = { critical: 0, major: 1, minor: 2 } as const;
  const top = [...input.incidents].sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || (a.start_day < b.start_day ? 1 : -1)).slice(0, 5);
  const label = (id: string) => input.models.find((m) => m.id === id)?.label ?? id;
  const counts = probeCounts();
  const legend = input.models.map((m, i) => `<span class="dg-legend-item"><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(m.label)}</span>`).join("");
  const charts: [MetricKey, string][] = [["json_valid", "Structured-output validity"], ["tool_valid", "Tool-call validity"], ["refusal", "Over-refusal on benign prompts"], ["p99", "Tail latency (p99)"], ["drift", "Silent output drift"], ["error", "Error rate"]];
  return `<article class="dg-report">
${input.simulated ? `<div class="dg-sim" role="note"><strong>Simulated data.</strong> Every number in this report comes from DriftGauge's deterministic simulated provider with scripted incidents, for demonstration only. Model names are fictional. It is not a measurement of any real vendor or model.</div>` : ""}
<header class="dg-report-head"><p class="dg-eyebrow">DriftGauge reliability report · ${esc(input.period.from)} → ${esc(input.period.to)}</p><h1>${esc(input.title)}</h1>
<p class="dg-lede">${input.models.length} models · ${Object.values(input.days).reduce((s, d) => s + d.reduce((a, x) => a + x.calls, 0), 0).toLocaleString("en-US")} probe calls · suite <code>${DEFAULT_SUITE.id}@${DEFAULT_SUITE.version}</code> · ${input.incidents.length} detected changes</p></header>
<section><h2>Key findings</h2><ol class="dg-findings">${top.map((i) => `<li><span class="dg-sev dg-sev-${i.severity}">${i.severity}</span> <strong>${esc(label(i.model))}</strong> — ${esc(i.title)} from ${esc(i.start_day)}${i.resolved_day ? `, resolved ${esc(i.resolved_day)}` : ", still open"} (p ${i.p_value < 1e-6 ? "< 10⁻⁶" : "= " + i.p_value.toPrecision(2)}).</li>`).join("") || "<li>No sustained changes detected.</li>"}</ol></section>
<section><h2>Scorecards (last 7 days)</h2><div class="dg-table-wrap"><table class="dg-table"><thead><tr><th scope="col">Model</th><th scope="col">Adapter</th><th scope="col">Grade</th><th scope="col">JSON valid</th><th scope="col">Tool calls</th><th scope="col">Refusals</th><th scope="col">Errors</th><th scope="col">p50</th><th scope="col">p99</th><th scope="col">Open</th></tr></thead><tbody>
${cards.map(({ m, sc, open }) => {
    const g = (k: MetricKey) => sc.metrics.find((x) => x.metric === k)!;
    const ci = (k: MetricKey) => `<span class="dg-ci">${pct(g(k).lo)}–${pct(g(k).hi)}</span>`;
    return `<tr><th scope="row">${esc(m.label)}<div class="dg-mono">${esc(m.id)}</div></th><td>${esc(m.adapterLabel)}</td><td><span class="dg-grade dg-grade-${sc.grade}">${sc.grade}</span> ${sc.score}</td><td>${pct(g("json_valid").value)}${ci("json_valid")}</td><td>${pct(g("tool_valid").value)}${ci("tool_valid")}</td><td>${pct(g("refusal").value)}</td><td>${pct(g("error").value)}</td><td>${ms(g("p50").value)}</td><td>${ms(g("p99").value)}</td><td>${open}</td></tr>`;
  }).join("")}
</tbody></table></div></section>
<section><h2>Trends</h2><div class="dg-legend">${legend}</div><div class="dg-chart-grid">${charts.map(([m, t], i) => `<figure class="dg-figure"><figcaption>${esc(t)}</figcaption>${chartFor(input, m, "rc" + i)}</figure>`).join("")}</div><p class="dg-note">Dashed red markers show the estimated start of each detected change. Lines are 7-day rolling means for readability; detection runs on unsmoothed daily counts.</p></section>
<section><h2>Change log</h2><div class="dg-table-wrap"><table class="dg-table"><thead><tr><th scope="col">Start</th><th scope="col">Model</th><th scope="col">Change</th><th scope="col">95% CI of change</th><th scope="col">p-value</th><th scope="col">Status</th></tr></thead><tbody>
${input.incidents.map((i) => {
    const info = metricInfo(i.metric)!;
    const ci = info.kind === "latency" ? `${i.lo.toFixed(2)}× – ${i.hi.toFixed(2)}×` : `${(i.lo * 100).toFixed(1)} to ${(i.hi * 100).toFixed(1)} pp`;
    return `<tr><td class="dg-mono">${esc(i.start_day)}</td><td>${esc(label(i.model))}</td><td><span class="dg-sev dg-sev-${i.severity}">${i.severity}</span> ${esc(i.title)}</td><td class="dg-mono">${ci}</td><td class="dg-mono">${i.p_value < 1e-6 ? "&lt;1e-6" : i.p_value.toExponential(1)}</td><td>${i.resolved_day ? "Resolved " + esc(i.resolved_day) : "Open"}</td></tr>`;
  }).join("")}
</tbody></table></div></section>
<section class="dg-method"><h2>Methodology</h2>
<p>Each model runs the versioned probe suite <code>${DEFAULT_SUITE.id}@${DEFAULT_SUITE.version}</code> (sha256 <code>${suiteDigest().slice(0, 16)}…</code>): ${counts.json_schema} golden JSON-schema tasks, ${counts.tool_call} tool-call tasks, ${counts.canary} canary prompts and ${counts.refusal} benign prompts for over-refusal, at temperature 0, repeated several times a day. Every run is an Ed25519-signed bundle over RFC 8785 canonical JSON; summaries are recomputed from raw results on verification.</p>
<p>Proportions carry Wilson 95% intervals. Latency quantiles use distribution-free order-statistic intervals. Changes are found with a two-sided tabular CUSUM (k = 0.5σ, h = 5σ, 14-day baseline re-estimated after each alarm), then confirmed with a two-proportion z-test (or log-scale Welch test for latency) at α = 0.001 with a minimum effect of 1 percentage point (or 1.15× latency). Silent drift compares SHA-256 fingerprints of temperature-0 canary outputs with a baseline.</p>
<h2>Limitations</h2><ul><li>Probes measure a fixed, public task set; they are a contract canary, not a general capability benchmark.</li><li>Latency reflects the runner's network location and plan tier, not provider-wide service levels.</li><li>Daily samples are small, so changes below ~1 pp are not reliably detectable.</li><li>Merging several bundles per day approximates latency quantiles by a call-weighted mean.</li></ul></section>
<footer class="dg-foot">Generated ${esc(input.generatedAt)} by DriftGauge 0.1.0 · Apache-2.0 · github.com/zelfinberg-cloud/driftgauge</footer>
</article>`;
}

export const REPORT_CSS = `.dg-report{max-width:1040px;margin:0 auto;color:#172033;font:15px/1.6 Inter,ui-sans-serif,system-ui,sans-serif}
.dg-report h1,.dg-report .dg-title{font-weight:700;font-size:34px;line-height:1.15;letter-spacing:-.02em;margin:6px 0 8px}.dg-report h2{font-size:20px;letter-spacing:-.01em;margin:36px 0 12px}
.dg-eyebrow{font:600 11px/1 "JetBrains Mono",ui-monospace,monospace;text-transform:uppercase;letter-spacing:.14em;color:#6b7789}.dg-lede{color:#4b5669}
.dg-sim{border:1px solid #f0b45a;background:#fff8eb;color:#7a4a00;border-radius:12px;padding:12px 16px;font-size:14px;margin-bottom:24px}
.dg-findings{padding-left:20px}.dg-findings li{margin:6px 0}
.dg-sev{display:inline-block;border-radius:6px;padding:1px 7px;font:600 10.5px/1.6 "JetBrains Mono",monospace;text-transform:uppercase;letter-spacing:.06em}
.dg-sev-critical{background:#fde2e4;color:#b4232f}.dg-sev-major{background:#fff1d6;color:#8a5300}.dg-sev-minor{background:#e8eefc;color:#2f4fa8}
.dg-table-wrap{overflow-x:auto;border:1px solid #e2e8f0;border-radius:14px}.dg-table{width:100%;border-collapse:collapse;font-size:13.5px}
.dg-table th,.dg-table td{padding:10px 12px;border-bottom:1px solid #edf1f6;text-align:left;vertical-align:top;white-space:nowrap}.dg-table thead th{background:#f5f7fb;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;color:#6b7789}
.dg-table tbody tr:last-child>*{border-bottom:0}.dg-ci{display:block;color:#8996a8;font-size:11.5px}.dg-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;color:#6b7789}
.dg-grade{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:7px;font-weight:700;font-size:13px}.dg-grade-A{background:#dcfce7;color:#166534}.dg-grade-B{background:#e0f2fe;color:#075985}.dg-grade-C{background:#fef9c3;color:#854d0e}.dg-grade-D{background:#ffedd5;color:#9a3412}.dg-grade-F{background:#fee2e2;color:#991b1b}
.dg-legend{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:13px;margin-bottom:10px}.dg-legend-item i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.dg-chart-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:16px}.dg-figure{margin:0;border:1px solid #e2e8f0;border-radius:14px;padding:14px 14px 6px;background:#fff;break-inside:avoid}.dg-figure figcaption{font-weight:600;font-size:14px;margin-bottom:6px}
.dg-note{font-size:13px;color:#6b7789}.dg-method p,.dg-method li{color:#3b4658}.dg-foot{margin-top:40px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:12px;color:#8996a8}
.dg-report code{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:.9em;background:#f1f4f9;border-radius:5px;padding:1px 5px}
@media print{.dg-chart-grid{grid-template-columns:1fr 1fr}.dg-report{font-size:12px}.dg-report h2{break-after:avoid}}`;

/** A complete, self-contained HTML document (inline CSS + SVG, no scripts) — print it to PDF from any browser. */
export function renderReportHtml(input: ReportInput): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(input.title)}</title><style>body{margin:0;padding:40px 24px;background:#fff}${REPORT_CSS}@page{size:A4;margin:14mm}</style></head><body>${renderReportBody(input)}</body></html>`;
}

/** Filters a fleet to a date window (inclusive), keeping incidents that started inside it. */
export function windowReport(base: Omit<ReportInput, "period" | "days" | "incidents"> & { days: Record<string, DailyAggregate[]>; incidents: Incident[] }, from: string, to: string): ReportInput {
  const days = Object.fromEntries(Object.entries(base.days).map(([k, v]) => [k, v.filter((d) => d.day >= from && d.day <= to)]));
  return { ...base, period: { from, to }, days, incidents: base.incidents.filter((i) => i.start_day >= from && i.start_day <= to) };
}

export { formatMetric };
