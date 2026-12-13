import { lineChart, metricInfo, metricValue, PALETTE, rolling, wilson, type DailyAggregate, type Incident, type MetricKey, type ProportionKey } from "@driftgauge/core";
import type { ModelView } from "@/server/data";

export const axisPct = (v: number) => {
  const p = v * 100;
  return (Math.abs(p - Math.round(p)) < 1e-9 ? Math.round(p).toString() : p.toFixed(1)) + "%";
};
export const axisMs = (v: number) => (v >= 1000 ? (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1) + "s" : Math.round(v) + "ms");
export const fmt = (m: MetricKey, v: number) => (metricInfo(m)?.kind === "latency" ? axisMs(v) : (v * 100).toFixed(v < 0.1 && v > 0 ? 2 : 1) + "%");
export const colorFor = (i: number) => PALETTE[i % PALETTE.length]!;
const short = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Pooled rolling proportion with a Wilson band (Σk/Σn over the window). */
function pooled(days: DailyAggregate[], key: ProportionKey, window: number) {
  return days.map((_, i) => {
    let k = 0;
    let n = 0;
    for (let j = Math.max(0, i - window + 1); j <= i; j++) {
      k += days[j]![key].k;
      n += days[j]![key].n;
    }
    const w = wilson(k, n);
    return { y: w.value, lo: w.lo, hi: w.hi };
  });
}

export function fleetChart(models: ModelView[], metric: MetricKey, id: string, opts: { dark?: boolean; height?: number; only?: string[] } = {}): string {
  const info = metricInfo(metric)!;
  const shown = models.filter((m) => !opts.only || opts.only.includes(m.model.id));
  const SKIP = 6; // the first rolling windows are partial
  const base = (shown[0]?.days ?? []).slice(SKIP);
  const labels = base.map((d) => short(d.day));
  const series = shown.map((m) => {
    const vals = rolling(m.days.map((d) => metricValue(d, metric)), 7).slice(SKIP);
    return { id: m.model.id, label: m.model.label, color: colorFor(models.indexOf(m)), points: vals.map((y, x) => ({ x, y })), emphasis: m.incidents.some((i) => i.metric === metric) };
  });
  const markers = shown.flatMap((m) => m.incidents.filter((i) => i.metric === metric).map((i) => ({ x: base.findIndex((d) => d.day === i.start_day), label: `${m.model.label}: ${i.title} (${i.start_day})`, color: i.severity === "critical" ? "#dc2626" : "#d97706" }))).filter((mk) => mk.x >= 0);
  const latency = info.kind === "latency";
  return lineChart(series, { id, title: `${info.label} — all models, 7-day rolling`, desc: info.help, xLabels: labels, yFormat: latency ? axisMs : axisPct, yMin: latency || metric === "refusal" || metric === "error" || metric === "drift" ? 0 : undefined, markers, dark: opts.dark, height: opts.height ?? 300 });
}

export function modelMetricChart(view: ModelView, metric: MetricKey, id: string, color = "#2563eb", width = 920): string {
  const info = metricInfo(metric)!;
  const days = view.days;
  const labels = days.map((d) => short(d.day));
  const markers = view.incidents.filter((i) => i.metric === metric).flatMap((i) => [
    { x: days.findIndex((d) => d.day === i.start_day), label: `Change detected: ${i.title}`, color: "#dc2626" },
    ...(i.resolved_day ? [{ x: days.findIndex((d) => d.day === i.resolved_day), label: "Recovered " + i.resolved_day, color: "#059669" }] : [])
  ]).filter((m) => m.x >= 0);
  if (info.kind === "latency") {
    const series = (["p50", "p95", "p99"] as const).map((k, i) => ({ id: k, label: k, color: ["#0891b2", "#7c3aed", "#db2777"][i]!, points: rolling(days.map((d) => d[k]), 5).map((y, x) => ({ x, y })), emphasis: k === metric }));
    const latencyMarkers = view.incidents.filter((i) => i.metric === "p99" || i.metric === "p50").map((i) => ({ x: days.findIndex((d) => d.day === i.start_day), label: i.title, color: "#dc2626" })).filter((m) => m.x >= 0);
    return lineChart(series, { id, title: "Latency p50 / p95 / p99 (5-day rolling)", desc: "Daily latency quantiles in milliseconds, 5-day rolling mean", xLabels: labels, yFormat: axisMs, yMin: 0, markers: latencyMarkers, height: 260 });
  }
  const pts = pooled(days, metric as ProportionKey, 7).map((p, x) => ({ x, ...p }));
  return lineChart([{ id: metric, label: info.label, color, points: pts, emphasis: true }], { id, title: `${info.label} (7-day pooled, 95% Wilson band)`, desc: info.help, xLabels: labels, yFormat: axisPct, yMin: info.bad === "up" ? 0 : undefined, markers, height: width < 900 ? 300 : 240, width });
}

export function incidentChart(view: ModelView, inc: Incident, id: string): string {
  const days = view.days;
  const at = days.findIndex((d) => d.day === inc.start_day);
  const from = Math.max(0, at - 28);
  const to = Math.min(days.length, at + 29);
  const slice = days.slice(from, to);
  const info = metricInfo(inc.metric)!;
  const labels = slice.map((d) => short(d.day));
  const markers = [{ x: at - from, label: "Estimated change point " + inc.start_day, color: "#dc2626" }];
  if (inc.resolved_day) {
    const r = slice.findIndex((d) => d.day === inc.resolved_day);
    if (r >= 0) markers.push({ x: r, label: "Recovered " + inc.resolved_day, color: "#059669" });
  }
  const points = info.kind === "latency" ? slice.map((d, x) => ({ x, y: d[inc.metric as "p99"] })) : pooled(slice, inc.metric as ProportionKey, 3).map((p, x) => ({ x, ...p }));
  return lineChart([{ id: inc.id, label: info.label, color: "#2563eb", points, emphasis: true }], { id, title: `${info.label} around the change`, desc: inc.title, xLabels: labels, yFormat: info.kind === "latency" ? axisMs : axisPct, yMin: info.kind === "latency" || info.bad === "up" ? 0 : undefined, markers, height: 300, width: 600 });
}

/** Weekly status grid: worst severity of any incident open during each week. */
export function weeklyStatus(view: ModelView, weeks: number): ("ok" | "minor" | "major" | "critical")[] {
  const days = view.days;
  const out: ("ok" | "minor" | "major" | "critical")[] = [];
  const rank = { ok: 0, minor: 1, major: 2, critical: 3 } as const;
  for (let w = weeks - 1; w >= 0; w--) {
    const end = days.length - w * 7;
    const startIdx = Math.max(0, end - 7);
    const a = days[startIdx]?.day;
    const b = days[end - 1]?.day;
    let worst: keyof typeof rank = "ok";
    if (a && b) for (const i of view.incidents) {
      const open = i.start_day <= b && (!i.resolved_day || i.resolved_day > a);
      if (open && rank[i.severity] > rank[worst]) worst = i.severity;
    }
    out.push(worst);
  }
  return out;
}
